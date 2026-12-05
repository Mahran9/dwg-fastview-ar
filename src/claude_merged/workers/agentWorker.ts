self.onmessage = (e: MessageEvent<any>) => { self.postMessage({ ok: true, id: e?.data?.id ?? null }); }; export {};
