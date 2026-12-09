const config = require('../config');
const { toDateOnlyString } = require('../services/donorService');

async function runEligibilityJob(donorRepo, eventBus, logger, dateStr = toDateOnlyString(new Date())) {
  const waitingDays = (await donorRepo.getWaitingDays('WHOLE_BLOOD')) || config.defaultWaitingDays;
  const newlyEligible = await donorRepo.findNewlyEligibleDonors(waitingDays, dateStr);

  for (const donor of newlyEligible) {
    if (eventBus) {
      await eventBus.publish('donor.eligible', {
        donor_id: donor.id,
        user_id: donor.user_id,
        blood_group: donor.blood_group,
        eligible_since: dateStr,
      });
    }
  }

  if (logger) {
    logger.info({ count: newlyEligible.length, date: dateStr }, 'Completed donor eligibility job');
  }
  return newlyEligible;
}

module.exports = { runEligibilityJob };
