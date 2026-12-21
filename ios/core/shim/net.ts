export const isIP = (s: string) => (/^\d{1,3}(\.\d{1,3}){3}$/.test(s) ? 4 : /^[0-9a-f:]+$/i.test(s) && s.includes(":") ? 6 : 0);
export class BlockList { addSubnet() {} addAddress() {} addRange() {} check() { return false; } }
export default { isIP, BlockList };
