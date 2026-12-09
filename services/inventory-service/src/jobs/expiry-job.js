const config = require('../config');
const { toDateOnlyString } = require('../services/inventoryService');

function daysBetween(laterStr, earlierStr) {
  const [y1, m1, d1] = laterStr.split('-').map(Number);
  const [y2, m2, d2] = earlierStr.split('-').map(Number);
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / (24 * 60 * 60 * 1000));
}

async function runExpiryJob(inventoryRepo, eventBus, logger, referenceDate = toDateOnlyString(new Date())) {
  const expiredUnits = await inventoryRepo.markExpiredUnits(referenceDate);
  for (const unit of expiredUnits) {
    if (eventBus) {
      await eventBus.publish('unit.expired', {
        unit_id: unit.id,
        blood_group: unit.blood_group,
        expires_on: toDateOnlyString(unit.expires_on),
        bank_id: unit.bank_id,
      });
    }
  }

  const expiringSoon = await inventoryRepo.findExpiringSoonUnits(
    referenceDate,
    config.expiringWarningDays
  );
  for (const unit of expiringSoon) {
    const expiresStr = toDateOnlyString(unit.expires_on);
    const daysRemaining = Math.max(0, daysBetween(expiresStr, referenceDate));
    if (eventBus) {
      await eventBus.publish('unit.expiring', {
        unit_id: unit.id,
        blood_group: unit.blood_group,
        expires_on: expiresStr,
        bank_id: unit.bank_id,
        days_remaining: daysRemaining,
      });
    }
  }

  if (logger) {
    logger.info(
      { expired: expiredUnits.length, expiringSoon: expiringSoon.length, referenceDate },
      'Completed inventory expiry job'
    );
  }

  return { expiredUnits, expiringSoon };
}

module.exports = { runExpiryJob };
