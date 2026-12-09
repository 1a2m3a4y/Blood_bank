const { z } = require('zod');
const { BLOOD_GROUPS, ALL_URGENCY_LEVELS, ALL_COMPONENTS } = require('@bloodlink/shared');

const createRequestSchema = z.object({
  blood_group: z.enum(BLOOD_GROUPS),
  // RED_CELLS remains a legacy inventory value; new requirements use the explicit component names below.
  component: z.enum(ALL_COMPONENTS.filter((component) => component !== 'RED_CELLS')).optional().default('WHOLE_BLOOD'),
  quantity: z.number().int().min(1).max(20).optional(),
  units_requested: z.number().int().min(1).max(20).optional(),
  urgency: z.enum(ALL_URGENCY_LEVELS),
  needed_by: z.string().datetime(),
  blood_bank_id: z.string().uuid(),
  bank_name: z.string().min(2).optional(),
  bank_phone: z.string().optional().nullable(),
  bank_address: z.string().optional().nullable(),
  bank_city: z.string().optional().nullable(),
  patient_ref: z.string().max(100).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  city: z.string().min(2).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
}).superRefine((v, ctx) => {
  if (!v.quantity && !v.units_requested) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['units_requested'], message: 'Units required must be between 1 and 20' });
  if (new Date(v.needed_by) <= new Date()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['needed_by'], message: 'Needed by must be in the future' });
});

const updateRequestSchema = z.object({
  urgency: z.enum(ALL_URGENCY_LEVELS).optional(),
  quantity: z.number().int().min(1).max(20).optional(),
  needed_by: z.string().datetime().optional(),
}).superRefine((v,ctx)=>{if(v.needed_by&&new Date(v.needed_by)<=new Date())ctx.addIssue({code:z.ZodIssueCode.custom,path:['needed_by'],message:'Needed by must be in the future'});});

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
  createRequestSchema,
  updateRequestSchema,
  validateBody,
};
