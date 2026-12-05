export async function CreateMLCEngine() { return { chat: { completions: { create: async () => ({ choices: [{ message: { content: "" } }] }) } } }; } export default { CreateMLCEngine };
