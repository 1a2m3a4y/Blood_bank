const { z } = require('zod');
const { ALL_ROLES } = require('@bloodlink/shared');

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  full_name: z.string().trim().min(2).optional(),
  phone: z.string().optional().nullable(),
});
const bootstrapAdminSchema=z.object({email:z.string().email(),full_name:z.string().min(2),phone:z.string().min(5)});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});

const updateUserSchema = z.object({
  full_name: z.string().min(2).optional(),
  phone: z.string().min(5).optional(),
  organisation: z.object({
    name: z.string().min(2).optional(),
    licence_number: z.string().optional(),
    city: z.string().min(2).optional(),
    address: z.string().optional(),
    phone: z.string().optional(),
  }).optional(),
});

const createAdminUserSchema = z.object({
  email: z.string().email(),
  full_name: z.string().min(2),
  phone: z.string().min(5),
  role: z.enum(['ADMIN', 'HOSPITAL', 'BLOOD_BANK', 'DONOR']),
  organisation: z.object({
    name: z.string().min(2),
    licence_number: z.string().optional().default(''),
    city: z.string().min(2),
    address: z.string().min(2),
    phone: z.string().min(5),
  }).optional(),
  donor: z.object({
    blood_group: z.enum(['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']),
    dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    city: z.string().min(2),
  }).optional(),
}).superRefine((value, ctx) => {
  if (['HOSPITAL', 'BLOOD_BANK'].includes(value.role) && !value.organisation) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['organisation'], message: 'Organisation details are required for this role' });
  }
  if (value.role === 'DONOR' && !value.donor) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['donor'], message: 'Blood group, date of birth, and city are required for donors' });
  }
});

const roleSchema = z.object({
  role: z.enum(ALL_ROLES),
  organisation: z.object({
    name: z.string().min(2),
    licence_number: z.string().optional().nullable(),
    city: z.string().min(2),
    address: z.string().optional().nullable(),
    phone: z.string().optional().nullable(),
  }).optional(),
}).superRefine((value, ctx) => {
  if (['HOSPITAL', 'BLOOD_BANK'].includes(value.role) && !value.organisation) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['organisation'], message: 'Organisation name and city are required for this role' });
  }
});
const statusSchema = z.object({ is_active: z.boolean() });
const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8),
});

const createFacilitySchema = z.object({
  name: z.string().min(2),
  type: z.enum(['HOSPITAL', 'BLOOD_BANK']),
  city: z.string().min(2),
  licence_number: z.string().optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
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
  registerSchema,
  bootstrapAdminSchema,
  loginSchema,
  refreshSchema,
  updateUserSchema,
  createAdminUserSchema,
  roleSchema,
  statusSchema,
  changePasswordSchema,
  createFacilitySchema,
  validateBody,
};
