const { ConflictError, NotFoundError, ValidationError, UNIT_STATUSES } = require('@bloodlink/shared');
const config = require('../config');

function toDateOnlyString(input) {
  if (!input) return null;
  if (typeof input === 'string') return input.slice(0, 10);
  return input.toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

const VALID_TRANSITIONS = {
  [UNIT_STATUSES.AVAILABLE]: [UNIT_STATUSES.RESERVED, UNIT_STATUSES.EXPIRED, UNIT_STATUSES.DISCARDED],
  [UNIT_STATUSES.RESERVED]: [
    UNIT_STATUSES.USED,
    UNIT_STATUSES.AVAILABLE,
    UNIT_STATUSES.EXPIRED,
    UNIT_STATUSES.DISCARDED,
  ],
  [UNIT_STATUSES.USED]: [],
  [UNIT_STATUSES.EXPIRED]: [],
  [UNIT_STATUSES.DISCARDED]: [],
};

class InventoryService {
  constructor(inventoryRepo, eventBus = null) {
    this.inventoryRepo = inventoryRepo;
    this.eventBus = eventBus;
  }

  async addUnit(actor, data) {
    const component = data.component || 'WHOLE_BLOOD';
    const collectedOn = toDateOnlyString(data.collected_on || new Date());
    let expiresOn = data.expires_on ? toDateOnlyString(data.expires_on) : null;

    if (!expiresOn) {
      const expiryDays =
        (await this.inventoryRepo.getExpiryDays(component)) || config.defaultWholeBloodExpiryDays;
      expiresOn = addDays(collectedOn, expiryDays);
    }

    if (expiresOn < collectedOn) {
      throw new ValidationError('expires_on cannot be before collected_on', 'INVALID_EXPIRY_DATE');
    }

    const unit = await this.inventoryRepo.createUnit(
      {
        blood_group: data.blood_group,
        component,
        collected_on: collectedOn,
        expires_on: expiresOn,
        bank_id: data.bank_id,
        source_volunteer_id: data.source_volunteer_id,
      },
      actor.id
    );

    if (this.eventBus) {
      await this.eventBus.publish('unit.added', {
        unit_id: unit.id,
        blood_group: unit.blood_group,
        component: unit.component,
        expires_on: toDateOnlyString(unit.expires_on),
        bank_id: unit.bank_id,
      });
    }

    return unit;
  }

  async getUnit(id) {
    const unit = await this.inventoryRepo.findById(id);
    if (!unit) {
      throw new NotFoundError('Blood unit not found', 'UNIT_NOT_FOUND');
    }
    return unit;
  }

  async listUnits(filters) {
    return this.inventoryRepo.listUnits(filters);
  }

  async updateUnitStatus(actor, id, { status, version }) {
    const current = await this.getUnit(id);

    if (current.version !== version) {
      throw new ConflictError(
        `Stale unit version: expected ${current.version}, got ${version}`,
        'STALE_VERSION_CONFLICT'
      );
    }

    const allowedNext = VALID_TRANSITIONS[current.status] || [];
    if (!allowedNext.includes(status)) {
      throw new ValidationError(
        `Invalid status transition from ${current.status} to ${status}`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const result = await this.inventoryRepo.updateStatusWithVersion(id, { status, version }, actor.id);
    if (result.notFound) {
      throw new NotFoundError('Blood unit not found', 'UNIT_NOT_FOUND');
    }
    if (result.conflict) {
      throw new ConflictError('Unit was modified concurrently', 'STALE_VERSION_CONFLICT');
    }

    if (status === UNIT_STATUSES.EXPIRED && this.eventBus) {
      await this.eventBus.publish('unit.expired', {
        unit_id: result.unit.id,
        blood_group: result.unit.blood_group,
        expires_on: toDateOnlyString(result.unit.expires_on),
        bank_id: result.unit.bank_id,
      });
    }

    return result.unit;
  }

  async deleteUnit(actor, id) {
    const deleted = await this.inventoryRepo.softDeleteUnit(id, actor.id);
    if (!deleted) {
      throw new NotFoundError('Blood unit not found', 'UNIT_NOT_FOUND');
    }
    return deleted;
  }

  async allocateUnits(actor, { bloodGroups, component, quantity }) {
    const today = toDateOnlyString(new Date());
    return this.inventoryRepo.allocateAvailableUnits({
      bloodGroups,
      component: component || 'WHOLE_BLOOD',
      quantity,
      actorId: actor.id,
      referenceDate: today,
    });
  }

  async releaseUnit(actor, id) {
    const unit = await this.getUnit(id);
    if (unit.status !== UNIT_STATUSES.RESERVED) {
      return unit;
    }
    return this.updateUnitStatus(actor, id, {
      status: UNIT_STATUSES.AVAILABLE,
      version: unit.version,
    });
  }
}

module.exports = { InventoryService, toDateOnlyString, addDays };
