const { z } = require('zod');
const { BLOOD_GROUPS, ALL_UNIT_STATUSES, ALL_COMPONENTS } = require('@bloodlink/shared');

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const addUnitSchema = z.object({
  blood_group: z.enum(BLOOD_GROUPS),
  component: z.enum(ALL_COMPONENTS).optional().default('WHOLE_BLOOD'),
  collected_on: z.string().regex(dateRegex, 'collected_on must be YYYY-MM-DD').optional(),
  expires_on: z.string().regex(dateRegex, 'expires_on must be YYYY-MM-DD').optional(),
  bank_id: z.string().min(1).optional(),
});

const updateUnitSchema = z.object({
  status: z.enum(ALL_UNIT_STATUSES),
  version: z.number().int().positive(),
});

const allocateUnitsSchema = z.object({
  bloodGroups: z.array(z.enum(BLOOD_GROUPS)).min(1),
  component: z.enum(ALL_COMPONENTS).optional().default('WHOLE_BLOOD'),
  quantity: z.number().int().min(1).max(50),
});

function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(parsed.error);
    }
    req.validatedBody = parsed.data;
    return next();
  };
}

module.exports = {
  addUnitSchema,
  updateUnitSchema,
  allocateUnitsSchema,
  validateBody,
};
