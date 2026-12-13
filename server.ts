import express from 'express'
import path from 'node:path'
import app from './server/index.js'

const vercelApp = express()
const indexHtml = path.join(process.cwd(), 'public', 'index.html')

vercelApp.get(['/', '/admin'], (_req, res, next) => {
  res.sendFile(indexHtml, error => {
    if (error) next(error)
  })
})

vercelApp.use(app)

export default vercelApp
