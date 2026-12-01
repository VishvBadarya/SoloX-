import { handleRequest } from '../backend/server.js'

export default function api(req, res) {
  return handleRequest(req, res)
}
