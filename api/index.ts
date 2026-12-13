import type { Request, Response } from 'express'
import app from '../server/index.js'

export default function handler(req: Request, res: Response) {
  const url = new URL(req.url ?? '/', 'http://vercel.local')
  const route = (
    url.searchParams.get('__vercel_path')
    ?? url.pathname.replace(/^\/api(?:\/index)?\/?/, '')
  ).replace(/^\/+/, '')
  url.searchParams.delete('__vercel_path')

  const apiPath = route ? `/api/${route}` : '/api'
  const query = url.searchParams.toString()
  req.url = query ? `${apiPath}?${query}` : apiPath

  app(req, res)
}
