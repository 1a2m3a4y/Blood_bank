const { z } = require('zod');
const { BLOOD_GROUPS, ALL_COMPONENTS } = require('@bloodlink/shared');

const phoneRegex = /^\d{10}$/;
const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const registerDonorSchema = z.object({
  full_name: z.string().min(2),
  blood_group: z.enum(BLOOD_GROUPS),
  dob: z.string().regex(dateRegex, 'dob must be YYYY-MM-DD'),
  phone: z.string().regex(phoneRegex, 'phone must be a 10-digit number'),
  city: z.string().min(2),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  last_donation_date: z.string().regex(dateRegex, 'last_donation_date must be YYYY-MM-DD').nullable().optional(),
  is_available: z.boolean().optional(),
  consent_given: z.literal(true, {
    errorMap: () => ({ message: 'Consent must be explicitly granted (true)' }),
  }),
});

const updateDonorSchema = z.object({
  full_name: z.string().min(2).optional(),
  phone: z.string().regex(phoneRegex, 'phone must be a 10-digit number').optional(),
  city: z.string().min(2).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  is_available: z.boolean().optional(),
});

const createDonationSchema = z.object({
  donated_on: z.string().regex(dateRegex, 'donated_on must be YYYY-MM-DD'),
  component: z.enum(ALL_COMPONENTS).optional().default('WHOLE_BLOOD'),
  location: z.string().min(2).optional(),
  notes: z.string().max(500).optional(),
});

const updateDonationSchema = z.object({
  location: z.string().min(2).optional(),
  notes: z.string().max(500).optional(),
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
  registerDonorSchema,
  updateDonorSchema,
  createDonationSchema,
  updateDonationSchema,
  validateBody,
};
