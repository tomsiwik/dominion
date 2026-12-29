import { callBlock, cfn, delegate, objc, type NativeObject } from '@dominion/native'

export interface Download { url: string; headers?: Record<string, string>; file: string; max: number; size?: number; sha256?: string; allowed: (url: string) => boolean }
const init = cfn('CC_SHA256_Init', 'i^v'), update = cfn('CC_SHA256_Update', 'i^v^vI'), final = cfn('CC_SHA256_Final', 'i^v^v')
const fail = (message: string) => Object.assign(new Error(message), { code: 'ERR_UPDATE_DOWNLOAD' })

/** Loads a URL into a new file, piece by piece, and gives the HTTP status. Redirects have to be allowed too. No cookies, no cache. */
export function download(o: Download): Promise<number> {
  if (!o.allowed(o.url)) return Promise.reject(fail(`${o.url} is not an https address`))
  return new Promise((done, failed) => {
    objc.NSFileManager.defaultManager().createFileAtPath_contents_attributes(o.file, null, null)
    const file = objc.NSFileHandle.fileHandleForWritingAtPath(o.file)
    if (!file) return failed(fail(`Cannot write ${o.file}`))
    let error: Error | undefined, status = 0, length = 0
    const sum = new ArrayBuffer(256)
    init(sum)
    const stop = (e: Error, task: NativeObject) => { error ??= e; task.cancel() }
    const target = delegate({
      'URLSession:task:willPerformHTTPRedirection:newRequest:completionHandler:'(_s: any, task: any, _r: any, request: any, next: any) {
        const url = request.URL().absoluteString()
        if (!o.allowed(url)) { stop(fail(`Redirected to ${url}, which is not an https address`), task); return callBlock(next, null) }
        // The app's headers may hold a secret for the first server.
        const same = objc.NSURL.URLWithString(o.url), to = request.mutableCopy()
        if (same.host() !== request.URL().host() || String(same.port()) !== String(request.URL().port())) for (const k in o.headers) to.setValue_forHTTPHeaderField(null, k)
        callBlock(next, to)
      },
      'URLSession:dataTask:didReceiveResponse:completionHandler:'(_s: any, _t: any, response: any, next: any) { status = response.statusCode(); callBlock(next, 1) },
      'URLSession:dataTask:didReceiveData:'(_s: any, task: any, data: any) {
        if (error) return
        length += data.length()
        if (length > (o.size ?? o.max)) return stop(fail(`The file is larger than ${o.size ?? o.max} bytes`), task)
        try {
          file.writeData_error(data)
          update(sum, data.bytes(), data.length())
        } catch (e: any) { stop(fail(`Cannot save the download: ${e.message}`), task) }
      },
      'URLSession:task:didCompleteWithError:'(_s: any, _t: any, e: any) {
        session.finishTasksAndInvalidate()
        try { file.closeAndReturnError() } catch (x: any) { error ??= fail(`Cannot save the download: ${x.message}`) }
        if (e) error ??= fail(`The download failed: ${e.localizedDescription()}`)
        if (!error && status === 200) {
          if (o.size !== undefined && length !== o.size) error = fail(`The file has ${length} bytes, not ${o.size}`)
          const digest = new Uint8Array(32)
          final(digest, sum)
          if (o.sha256 && [...digest].map(b => b.toString(16).padStart(2, '0')).join('') !== o.sha256.toLowerCase()) error ??= fail('The file does not match its sha256')
        }
        error ? failed(error) : done(status)
      },
    }, ['NSURLSessionDataDelegate'])
    const config = objc.NSURLSessionConfiguration.ephemeralSessionConfiguration()
    config.setTimeoutIntervalForRequest(60)
    const session = objc.NSURLSession.sessionWithConfiguration_delegate_delegateQueue(config, target, objc.NSOperationQueue.mainQueue())
    const request = objc.NSMutableURLRequest.requestWithURL(objc.NSURL.URLWithString(o.url))
    request.setCachePolicy(1)
    for (const k in o.headers) request.setValue_forHTTPHeaderField(String(o.headers[k]), k)
    session.dataTaskWithRequest(request).resume()
  })
}
