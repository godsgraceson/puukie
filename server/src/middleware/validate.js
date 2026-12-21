export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse({
      body: req.body,
      params: req.params,
      query: req.query
    });

    if (!result.success) {
      return res.status(400).json({
        message: result.error.issues[0]?.message || "Check the submitted fields.",
        errors: result.error.flatten()
      });
    }

    req.validated = {
      ...(req.validated || {}),
      ...result.data,
      body: { ...(req.validated?.body || {}), ...(result.data.body || {}) },
      params: { ...(req.validated?.params || {}), ...(result.data.params || {}) },
      query: { ...(req.validated?.query || {}), ...(result.data.query || {}) }
    };
    next();
  };
}
