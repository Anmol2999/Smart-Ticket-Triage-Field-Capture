export function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Image must be 10 MB or smaller.' });
  if (error?.message === 'Only image attachments are allowed.') return res.status(400).json({ error: error.message });
  if (error?.code === 'credit_balance_exhausted' || error?.type === 'insufficient_quota') {
    return res.status(503).json({ error: 'OpenAI API credits are exhausted. Add credits to the API project before running AI triage.' });
  }
  if (error?.status === 401) return res.status(503).json({ error: 'OpenAI API authentication failed. Check OPENAI_API_KEY.' });
  if (error?.status === 429) return res.status(503).json({ error: 'OpenAI API rate limit reached. Try AI triage again later.' });
  console.error(error);
  res.status(500).json({ error: 'Internal server error.' });
}
