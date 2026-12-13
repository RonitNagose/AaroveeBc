import type { Request, Response } from 'express'
import app from '../server/index.js'

export default function handler(req: Request, res: Response) {
  const requestUrl = req.url ?? '/'
  if (requestUrl !== '/api' && !requestUrl.startsWith('/api/')) {
    req.url = `/api${requestUrl.startsWith('/') ? requestUrl : `/${requestUrl}`}`
  }
  app(req, res)
}
