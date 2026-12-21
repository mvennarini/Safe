// Sul Mac la cartella chiede a brctl di scaricare i file di iCloud non ancora presenti; su iPhone lo fa Swift.
declare const N: any;
export function execFile(cmd: string, args: string[], cb?: (e: Error | null) => void) { if (cmd === "brctl" && args[0] === "download" && args[1]) N.download(args[1]); cb?.(null); return { on() { return this; } }; }
export default { execFile };
