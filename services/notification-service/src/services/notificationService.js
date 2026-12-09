const { ForbiddenError, NotFoundError, ROLES } = require('@bloodlink/shared');

function buildNotificationMessage(event) {
  const { event_type, payload = {} } = event;
  switch (event_type) {
    case 'donor.registered':
      return {
        recipientId: payload.user_id,
        to: payload.email,
        subject: 'Welcome to BloodLink',
        body: `Hello ${payload.full_name}, thank you for registering as a ${payload.blood_group} donor in ${payload.city}.`,
      };
    case 'donor.eligible':
      return {
        recipientId: payload.user_id,
        subject: 'You are eligible to donate blood again',
        body: `Your waiting period has ended as of ${payload.eligible_since}. Your ${payload.blood_group} donation can save lives.`,
      };
    case 'unit.expiring':
      return {
        recipientId: payload.bank_id,
        subject: `Expiring Stock Alert: ${payload.blood_group} unit`,
        body: `Blood unit ${payload.unit_id} (${payload.blood_group}) at ${payload.bank_id} expires on ${payload.expires_on} (${payload.days_remaining} days left).`,
      };
    case 'unit.expired':
      return {
        recipientId: payload.bank_id,
        subject: `Expired Blood Unit: ${payload.blood_group}`,
        body: `Blood unit ${payload.unit_id} (${payload.blood_group}) expired on ${payload.expires_on} and was marked EXPIRED.`,
      };
    case 'request.created':
      return {
        recipientId: payload.hospital_id,
        subject: `Blood Request Logged (${payload.urgency}): ${payload.blood_group}`,
        body: `Your ${payload.urgency} request ${payload.request_id} for ${payload.quantity} unit(s) of ${payload.blood_group} is now matching.`,
      };
    case 'request.submitted':
      return { recipientId:payload.blood_bank_id,subject:'New hospital blood request',body:`Hospital request ${payload.request_id} is awaiting your review.` };
    case 'request.published':
      return { recipientId:payload.hospital_id,subject:'Blood request published',body:`Your request ${payload.request_id} was accepted and published to eligible local donors.` };
    case 'request.rejected':
      return { recipientId:payload.hospital_id,subject:'Blood request declined',body:`Your request ${payload.request_id} was declined by the blood bank. ${payload.reason||''}` };
    case 'volunteer.created':
      return { recipientId:payload.blood_bank_id,subject:'A donor volunteered',body:`A donor volunteered for requirement ${payload.request_id}. Review their offer in BloodLink.` };
    case 'volunteer.confirmed':
      return { recipientId:payload.donor_user_id,to:payload.donor_email,subject:'Your donation is confirmed',body:`Your donation is scheduled for ${payload.scheduled_at||'the confirmed time'} at ${payload.location||'the confirmed location'}.` };
    case 'volunteer.declined':
      return { recipientId:payload.donor_user_id,subject:'Update on your donation offer',body:`The blood bank could not accept your offer. ${payload.reason||''}` };
    case 'volunteer.donated':
      return { recipientId:payload.donor_user_id,subject:'Thank you for donating',body:`Your completed donation has been recorded in BloodLink.` };
    case 'user.disabled':
      return { recipientId:payload.user_id,to:payload.email,subject:'BloodLink access disabled',body:'Your BloodLink account has been disabled. Contact an administrator if you believe this was a mistake.' };
    case 'user.role_changed':
      return { recipientId:payload.user_id,subject:'BloodLink role updated',body:`Your account role is now ${payload.role}.` };
    case 'match.created':
      return {
        recipientId: payload.donor_user_id || payload.donor_id || payload.request_id,
        subject: `[${payload.urgency}] Blood Match Invitation: ${payload.blood_group}`,
        body: `A hospital urgently needs ${payload.blood_group} blood (Request ${payload.request_id}). Please accept or decline match ${payload.match_id}.`,
      };
    case 'match.accepted':
      return {
        recipientId: payload.hospital_id || payload.request_id,
        subject: 'Donor Match Accepted',
        body: `Match ${payload.match_id} for request ${payload.request_id} has been accepted.`,
      };
    case 'request.fulfilled':
      return {
        recipientId: payload.hospital_id,
        subject: `Blood Request Fulfilled: ${payload.blood_group}`,
        body: `Request ${payload.request_id} for ${payload.quantity} unit(s) of ${payload.blood_group} has been fulfilled.`,
      };
    default:
      return null;
  }
}

class NotificationService {
  constructor(notificationRepo, emailProvider) {
    this.notificationRepo = notificationRepo;
    this.emailProvider = emailProvider;
  }

  async listOwn(actor, pagination) {
    return this.notificationRepo.listByRecipient(actor.id, pagination);
  }

  async markRead(actor, id) {
    const notification = await this.notificationRepo.findById(id);
    if (!notification) {
      throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
    }
    if (actor.role !== ROLES.ADMIN && notification.recipient_id !== actor.id) {
      throw new ForbiddenError('Cannot modify another user notification', 'FORBIDDEN');
    }
    return this.notificationRepo.markAsRead(id);
  }

  async handleEvent(event) {
    if (!event || !event.event_id) return null;
    const processed = await this.notificationRepo.isEventProcessed(event.event_id);
    if (processed) return null;

    const msg = buildNotificationMessage(event);
    if (!msg || !msg.recipientId) {
      await this.notificationRepo.markEventProcessed(event.event_id);
      return null;
    }

    const sendRes = this.emailProvider
      ? await this.emailProvider.sendWithRetry({
          to: msg.to,
          subject: msg.subject,
          text: msg.body,
        })
      : { success: true };

    const record = await this.notificationRepo.createNotification({
      recipient_id: msg.recipientId,
      channel: 'EMAIL',
      subject: msg.subject,
      body: msg.body,
      status: sendRes.success ? 'SENT' : 'FAILED',
      event_id: event.event_id,
    });

    await this.notificationRepo.markEventProcessed(event.event_id);
    return record;
  }
}

module.exports = { NotificationService, buildNotificationMessage };
