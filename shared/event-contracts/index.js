const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const schemas = {
  'donor.registered': require('./donor.registered.v1.json'),
  'donor.eligible': require('./donor.eligible.v1.json'),
  'unit.added': require('./unit.added.v1.json'),
  'unit.expiring': require('./unit.expiring.v1.json'),
  'unit.expired': require('./unit.expired.v1.json'),
  'request.created': require('./request.created.v1.json'),
  'match.created': require('./match.created.v1.json'),
  'match.accepted': require('./match.accepted.v1.json'),
  'match.declined': require('./match.declined.v1.json'),
  'request.fulfilled': require('./request.fulfilled.v1.json'),
};

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

const validators = Object.fromEntries(
  Object.entries(schemas).map(([name, schema]) => [name, ajv.compile(schema)])
);

function validateEvent(eventType, event) {
  const validate = validators[eventType];
  if (!validate) {
    return { valid: false, errors: [`Unknown event contract: ${eventType}`] };
  }
  const valid = validate(event);
  return {
    valid,
    errors: valid ? [] : (validate.errors || []).map((e) => `${e.instancePath} ${e.message}`),
  };
}

module.exports = {
  schemas,
  validateEvent,
};
