// Le passkey del sito nell'app non ci sono (servirebbe un dominio associato): queste funzioni non si raggiungono.
const no = async (): Promise<any> => { throw new Error("passkey non disponibili nell'app"); };
export const generateAuthenticationOptions = no, generateRegistrationOptions = no, verifyAuthenticationResponse = no, verifyRegistrationResponse = no;
