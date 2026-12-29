// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import {
	type RPCSchema,
	type RPCTransport,
	type RPCRequestOptions,
	type ElectrobunRPCSchema,
	type ElectrobunRPCConfig,
	type RPCWithTransport,
	createRPC,
	defineElectrobunRPC,
} from "../shared/rpc.ts";
import {
	type WebviewTagElement,
	type WebviewEventTypes,
} from "./webviewtag.ts";
import { type WgpuTagElement, type WgpuEventTypes } from "./wgputag.ts";
import "./global.ts";
import { canQueueHostSocketPacket, HOST_SOCKET_PAYLOAD_LIMIT } from "./hostSocketLimits.ts";
import { hostLinkStep, type HostLink, type HostLinkEvent } from "./hostLink.ts";

const WEBVIEW_ID = window.__electrobunWebviewId;

type QueuedHostMessage = {
	message: string;
	markSent: () => void;
};

type SettledHostMessage =
	| { status: "fulfilled"; value: unknown }
	| { status: "rejected"; reason: unknown };

class Electroview<T extends RPCWithTransport> {
	hostSocket?: WebSocket;
	/** Where the socket is. See hostLink.ts. */
	hostLink: HostLink = "none";
	// Every message to the host, in the order it was sent. One loop empties it, so none overtakes another.
	hostSocketSendQueue: QueuedHostMessage[] = [];
	flushingHostSocketSendQueue = false;
	linuxHostSocketDispatchTail: Promise<void> = Promise.resolve();
	// user's custom rpc browser <-> bun
	rpc?: T;
	rpcHandler?: (msg: unknown) => void;
	carrots = {
		invoke: <R = unknown>(
			carrotId: string,
			method: string,
			params?: unknown,
			options?: { windowId?: string },
		) => this.invokeCarrot<R>(carrotId, method, params, options),
	};

	constructor(config: { rpc: T }) {
		this.rpc = config.rpc;
		this.init();
	}

	init() {
		this.initSocketToHost();

		// Set up handler for user RPC messages from the host runtime.
		const hostMessageHandler = this.receiveMessageFromHost.bind(this);
		window.__electrobun!.receiveMessageFromHost = hostMessageHandler;
		window.__electrobun!.receiveMessageFromBun = hostMessageHandler;

		if (this.rpc) {
			this.rpc.setTransport(this.createTransport());
		}

		const pendingMessages = window.__electrobunPendingHostMessages;
		if (pendingMessages?.length) {
			window.__electrobunPendingHostMessages = [];
			for (const message of pendingMessages) {
				hostMessageHandler(message);
			}
		}
	}

	initSocketToHost() {
		const hostSocketPort = window.__electrobunHostSocketPort ?? window.__electrobunRpcSocketPort;
		// Native-only RPC publishes port 0; remote browsers have no port/view ID.
		if (!hostSocketPort || !WEBVIEW_ID || !window.__electrobunHostSocketToken) {
			return;
		}

		// Note: Using ws:// for loopback is intentional - all RPC messages are
		// encrypted with per-webview AES-GCM keys, making TLS redundant
		const socket = new WebSocket(
			`ws://127.0.0.1:${hostSocketPort}/socket?webviewId=${WEBVIEW_ID}`,
			`electrobun-rpc.${window.__electrobunHostSocketToken}`,
		);

		this.hostSocket = socket;
		this.stepHostLink("connect");

		socket.addEventListener("open", () => {
			this.stepHostLink("open");
		});

		socket.addEventListener("message", async (event) => {
			const message = event.data;
			if (typeof message === "string") {
				try {
					const packet = JSON.parse(message);
					this.stepHostLink("message");
					if (
						typeof packet?.encryptedData === "string" &&
						typeof packet?.iv === "string" &&
						typeof packet?.tag === "string"
					) {
						if (window.__electrobunPlatform === "linux") {
							const decodedMessage = window
								.__electrobun_decrypt(
									packet.encryptedData,
									packet.iv,
									packet.tag,
								)
								.then((decrypted) => JSON.parse(decrypted));
							this.queueLinuxHostSocketDispatch(decodedMessage);
							return;
						}
						const decrypted = await window.__electrobun_decrypt(
							packet.encryptedData,
							packet.iv,
							packet.tag,
						);
						this.rpcHandler?.(JSON.parse(decrypted));
					} else {
						this.rpcHandler?.(packet);
					}
				} catch (err) {
					console.error("Error parsing bun message:", err);
				}
			} else if (message instanceof Blob) {
				// Handle binary data (e.g., convert Blob to ArrayBuffer if needed)
			} else {
				console.error("UNKNOWN DATA TYPE RECEIVED:", event.data);
			}
		});

		socket.addEventListener("error", (event) => {
			this.stepHostLink("error");
			console.error("Socket error:", event);
		});

		socket.addEventListener("close", (_event) => {
			this.stepHostLink("close");
			// console.log("Socket closed:", event);
		});
	}

	/** The only writer of hostLink. What waits is looked at again: it may leave now, by the socket or the bridge. */
	stepHostLink(event: HostLinkEvent) {
		const was = this.hostLink;
		this.hostLink = hostLinkStep(was, event);
		if (this.hostLink !== was) void this.flushHostSocketSendQueue();
	}

	queueLinuxHostSocketDispatch(decodedMessage: Promise<unknown>) {
		// Start WebCrypto work as each frame arrives, but dispatch in frame order.
		// Attaching both handlers immediately also prevents delayed rejections from
		// being reported as unhandled while an earlier frame is still decrypting.
		const settledMessage: Promise<SettledHostMessage> = decodedMessage.then(
			(value) => ({ status: "fulfilled", value }),
			(reason) => ({ status: "rejected", reason }),
		);

		this.linuxHostSocketDispatchTail = this.linuxHostSocketDispatchTail
			.then(async () => {
				const result = await settledMessage;
				if (result.status === "rejected") {
					console.error("Error parsing bun message:", result.reason);
					return;
				}
				this.rpcHandler?.(result.value);
			})
			.catch((err) => {
				// Keep a single bad frame or handler from poisoning the dispatch tail.
				console.error("Error parsing bun message:", err);
			});
	}

	createTransport(): RPCTransport {
		const that = this;
		return {
			send(message: unknown) {
				try {
					const messageString = JSON.stringify(message);
					return that.sendMessageToHost(messageString);
				} catch (error) {
					console.error("host: failed to serialize message to webview", error);
				}
			},
			registerHandler(handler: (msg: unknown) => void) {
				that.rpcHandler = handler;
			},
		};
	}

	sendMessageToHost(msg: string): Promise<void> {
		return new Promise((markSent) => {
			this.hostSocketSendQueue.push({ message: msg, markSent });
			void this.flushHostSocketSendQueue();
		});
	}

	canSendToHostSocket() {
		return (
			this.hostLink === "open" &&
			this.hostSocket?.readyState === WebSocket.OPEN
		);
	}

	async sendMessageToHostSocket(msg: string) {
		if (!this.canSendToHostSocket()) {
			return false;
		}

		try {
			const socket = this.hostSocket!;
			// Avoid encrypting a packet already too large for the wire budget.
			if (msg.length > HOST_SOCKET_PAYLOAD_LIMIT) return false;
			if (window.__electrobunPlaintextHostSocket) {
				const plaintextBytes = new TextEncoder().encode(msg).byteLength;
				if (!canQueueHostSocketPacket(plaintextBytes, socket.bufferedAmount)) return false;
				socket.send(msg);
				return true;
			}
			const { encryptedData, iv, tag } =
				await window.__electrobun_encrypt(msg);

			const encryptedPacket = {
				encryptedData: encryptedData,
				iv: iv,
				tag: tag,
			};
			const encryptedPacketString = JSON.stringify(encryptedPacket);
			// Encryption is asynchronous: a navigation/close may have replaced the
			// socket while it was running. Only send to the original live socket.
			if (socket !== this.hostSocket || !this.canSendToHostSocket() ||
				!canQueueHostSocketPacket(encryptedPacketString.length, socket.bufferedAmount)) return false;
			socket.send(encryptedPacketString);
			return true;
		} catch (error) {
			console.error("Error sending message to host via socket:", error);
			return false;
		}
	}

	sendMessageToHostViaFallback(queuedMessage: QueuedHostMessage) {
		try {
			window.__electrobunHostBridge?.postMessage(queuedMessage.message);
		} catch (error) {
			console.error("Error sending message to host via native bridge:", error);
		} finally {
			queuedMessage.markSent();
		}
	}

	async flushHostSocketSendQueue() {
		if (this.flushingHostSocketSendQueue) {
			return;
		}

		this.flushingHostSocketSendQueue = true;
		try {
			while (this.hostSocketSendQueue.length > 0) {
				// Messages wait only while the socket is being opened.
				if (this.hostLink === "connecting") return;
				const queuedMessage = this.hostSocketSendQueue.shift()!;
				if (
					this.canSendToHostSocket() &&
					(await this.sendMessageToHostSocket(queuedMessage.message))
				) {
					queuedMessage.markSent();
				} else {
					// If sockets are unavailable, hand the packet to the native bridge.
					this.sendMessageToHostViaFallback(queuedMessage);
				}
			}
		} finally {
			this.flushingHostSocketSendQueue = false;
		}
	}

	receiveMessageFromHost(msg: unknown) {
		// NOTE: in the webview messages are passed by executing window.__electrobun.receiveMessageFromHost(object)
		// so they're already parsed into an object here
		if (this.rpcHandler) {
			this.rpcHandler(msg);
		}
	}

	async invokeCarrot<R = unknown>(
		carrotId: string,
		method: string,
		params?: unknown,
		options?: { windowId?: string },
	): Promise<R> {
		const requestProxy = (this.rpc as any)?.request;
		if (!requestProxy || typeof requestProxy.invokeCarrot !== "function") {
			throw new Error("Renderer carrot invocation is not available in this Electrobun host.");
		}
		return requestProxy.invokeCarrot({
			carrotId,
			method,
			params,
			windowId: options?.windowId,
		}) as Promise<R>;
	}
	static defineRPC<Schema extends ElectrobunRPCSchema>(
		config: ElectrobunRPCConfig<Schema, "webview">,
	) {
		return defineElectrobunRPC("webview", {
			...config,
			extraRequestHandlers: {
				evaluateJavascriptWithResponse: ({ script }: { script: string }) => {
					return new Promise((resolve) => {
						try {
							const resultFunction = new Function(script);
							const result = resultFunction();

							if (result instanceof Promise) {
								result
									.then((resolvedResult) => {
										resolve(resolvedResult);
									})
									.catch((error) => {
										console.error("bun: async script execution failed", error);
										resolve(String(error));
									});
							} else {
								resolve(result);
							}
						} catch (error) {
							console.error("bun: failed to eval script", error);
							resolve(String(error));
						}
					});
				},
			},
		});
	}
}

export {
	type RPCSchema,
	type RPCRequestOptions,
	type ElectrobunRPCSchema,
	type ElectrobunRPCConfig,
	createRPC,
	Electroview,
	type WebviewTagElement,
	type WebviewEventTypes,
	type WgpuTagElement,
	type WgpuEventTypes,
};

const Electrobun = {
	Electroview,
};

export default Electrobun;
