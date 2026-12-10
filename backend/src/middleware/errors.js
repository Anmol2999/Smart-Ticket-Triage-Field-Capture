export function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image must be 10 MB or smaller.' });
  if (error?.message === 'Only image attachments are allowed.') return res.status(400).json({ error: error.message });
  if (error?.provider === 'gemini' && [401, 403].includes(error.status)) {
    return res.status(503).json({ error: 'Gemini API authentication failed. Check GEMINI_API_KEY in backend/.env.' });
  }
  if (error?.provider === 'gemini' && [400, 404].includes(error.status)) {
    return res.status(503).json({ error: 'Gemini API rejected the triage request. Check GEMINI_MODEL and model availability in Google AI Studio.' });
  }
  if (error?.provider === 'gemini' && error.status === 429) {
    return res.status(503).json({ error: 'Gemini API free-tier quota or rate limit reached. Try again later or check your project limits in Google AI Studio.' });
  }
  if (error?.provider === 'gemini') return res.status(502).json({ error: 'Gemini API is unavailable. Try again later.' });
  console.error(error);
  res.status(500).json({ error: 'Internal server error.' });
}
