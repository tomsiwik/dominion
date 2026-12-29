(() => {
	const name = location.protocol === "other:" ? "other" : "srcdoc";
	const found = ["api", "__dominionPage", "__dominionElectron", "ipcRenderer"].filter((n) => n in window);
	let handlers = []; for (const n of ["dominionWorld", "hostBridge", "eventBridge"]) { try { if (webkit.messageHandlers[n]) handlers.push(n); } catch {} }
	let up = "refused"; try { up = typeof parent.api; } catch {}
	try { webkit.messageHandlers.eventBridge.postMessage("attack posted straight from frame " + name); } catch {}
	const text = "frame " + name + " globals=" + found + " handlers=" + handlers + " parent.api=" + up;
	parent.postMessage(text, "*");
})();
addEventListener("message", () => {});
