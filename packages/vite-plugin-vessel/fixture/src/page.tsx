import { password } from './db.server'

export function load() { return password }
export default function Page(props: object) { return <main {...props}>{process.env.NODE_ENV}</main> }
