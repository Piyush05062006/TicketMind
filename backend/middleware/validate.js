/** Validates req.body / req.params against zod schemas and replaces them with the parsed values. */
module.exports = (schemas) => (req, res, next) => {
  for (const part of ['body', 'params']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      return res.status(400).json({
        message: 'Validation failed',
        errors: result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      });
    }
    // Express 5 makes req.query a getter, but body/params are assignable
    req[part] = result.data;
  }
  next();
};
