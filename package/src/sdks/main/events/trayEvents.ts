// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import ElectrobunEvent from "./event.ts";

type TrayClickedData = { id: number; action: string; data?: unknown };

export default {
	trayClicked: (data: TrayClickedData) =>
		new ElectrobunEvent<TrayClickedData, { allow: boolean }>(
			"tray-clicked",
			data,
		),
};
