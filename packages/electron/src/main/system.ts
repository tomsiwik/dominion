import { rt } from '../host.ts'
import { event } from '../event.ts'
import EventEmitter from '../node/events.ts'
import { main } from './stubs.ts'

export class Notification extends (main.klass('Notification') as typeof EventEmitter) {
  title: string
  body: string
  constructor(o: Electron.NotificationConstructorOptions = {}) {
    super()
    this.title = o.title ?? ''
    this.body = o.body ?? ''
  }
  static isSupported(): boolean { return true }
  show(): void {
    rt.call('notification.show', { title: this.title, body: this.body })
      .then(() => this.emit('show', event()), e => this.emit('failed', event(), String(e?.message ?? e)))
  }
}
