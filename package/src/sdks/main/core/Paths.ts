// From Electrobun (https://github.com/blackboardsh/electrobun), MIT. See package/NOTICE.md.
import { execPath } from "cottontail:process";
import { dirname, resolve } from "cottontail:path";

export const RESOURCES_FOLDER = resolve(dirname(execPath), "../Resources");

export const VIEWS_FOLDER = resolve(RESOURCES_FOLDER, "app/views");
