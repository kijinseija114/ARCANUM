import { ArcanaLanguageServer } from './server'
import type { Incoming } from './protocol'

const server = new ArcanaLanguageServer()
self.onmessage = (event: MessageEvent<Incoming>) => {
  server.receive(event.data, response => self.postMessage(response))
}
