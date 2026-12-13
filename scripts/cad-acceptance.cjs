const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");

const root = process.cwd();
const scratch = path.join(root, ".wrangler");
fs.mkdirSync(scratch, { recursive: true });
const profileRoot = fs.realpathSync(scratch);
assert.equal(path.relative(fs.realpathSync(root), profileRoot).toLowerCase(), ".wrangler");
const profile = fs.mkdtempSync(path.join(profileRoot, "cad-browser-"));
const dist = path.join(root, "dist");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".pdf": "application/pdf" };
const proofResources = new Map(Object.entries({
  "/proof/pdf.mjs": "node_modules/pdfjs-dist/build/pdf.mjs",
  "/proof/pdf.worker.mjs": "node_modules/pdfjs-dist/build/pdf.worker.mjs",
  "/proof/pdf_viewer.mjs": "node_modules/pdfjs-dist/web/pdf_viewer.mjs",
  "/proof/arabic.pdf": "output/pdf/arabic-cad-plot-proof.pdf",
  "/proof/native.pdf": ".wrangler/cad-app-arabic-native.pdf",
}));
const server = http.createServer((request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  if (proofResources.has(url.pathname)) {
    const resource = path.join(root, proofResources.get(url.pathname));
    if (!fs.existsSync(resource)) return response.writeHead(404).end();
    response.setHeader("Content-Type", types[path.extname(resource)]);
    return fs.createReadStream(resource).pipe(response);
  }
  const filename = path.resolve(dist, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
  if (!filename.startsWith(dist + path.sep) || !fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
    return response.writeHead(404).end();
  }
  response.setHeader("Content-Type", types[path.extname(filename)] || "application/octet-stream");
  fs.createReadStream(filename).pipe(response);
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, count = 70) {
  for (let i = 0; i < count; i++) {
    const result = await check();
    if (result) return result;
    await pause(150);
  }
  throw new Error("Timed out: " + label);
}

function samplePdf(two=false) {
  const stream = "1 w\n80 80 m 280 80 l S\nBT /F1 14 Tf 80 100 Td (CAD test) Tj ET\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  if(two){objects[1]="<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>";objects.push(objects[2]);}
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
    return offset;
  });
  const xref = pdf.length;
  return pdf + "xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n" + offsets.map((offset) => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
}

const sampleDxf = [
  0,"SECTION",2,"HEADER",9,"$ACADVER",1,"AC1015",9,"$INSUNITS",70,4,0,"ENDSEC",
  0,"SECTION",2,"ENTITIES",0,"LINE",8,"0",10,0,20,0,30,0,11,1000,21,0,31,0,
  0,"LINE",8,"0",10,1000,20,0,30,0,11,1000,21,500,31,0,0,"ENDSEC",0,"EOF",
].join("\n");

let chrome, socket;
async function run() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port + "/";
  // Keep Chrome from downloading and locking a spellcheck dictionary in the disposable profile.
  fs.mkdirSync(path.join(profile, "Default"));
  fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({
    browser: { enable_spellchecking: false }, spellcheck: { dictionaries: [] },
  }));
  chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
    "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
  ], { windowsHide: true, stdio: "ignore" });
  const debug = await until(() => {
    if (chrome.exitCode !== null) throw Error("Chrome exited with " + chrome.exitCode);
    try { return fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/)[0]; } catch {}
  }, "Chrome DevTools", 1200);
  const pages = await (await fetch("http://127.0.0.1:" + debug + "/json/list")).json();
  socket = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 0;
  const pending = new Map(), errors = [];
  socket.onmessage = ({ data }) => {
    const event = JSON.parse(data);
    if (event.id) {
      const request = pending.get(event.id);
      if (!request) return;
      pending.delete(event.id);
      if (event.error) request.reject(event.error);
      else request.resolve(event.result);
    } else if (event.method === "Runtime.exceptionThrown") {
      errors.push(event.params.exceptionDetails.exception?.description || event.params.exceptionDetails.text);
    } else if (event.method === "Page.javascriptDialogOpening" && event.params.type === "beforeunload") {
      void cdp("Page.handleJavaScriptDialog", {accept:true});
    }
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, {resolve, reject});
    socket.send(JSON.stringify({id, method, params}));
  });
  const evaluate = async (expression) => {
    const result = await cdp("Runtime.evaluate", {expression, returnByValue:true, awaitPromise:true, userGesture:true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  const query = (selector) => "document.querySelector(" + JSON.stringify(selector) + ")";
  const button = (label, ancestor = "document") => "[..." + ancestor + ".querySelectorAll('button')].find(b=>b.textContent.trim()===" + JSON.stringify(label) + ")";
  const stage = query('[aria-label="Drawing Canvas"],[aria-label="لوحة الرسم"]');
  const ribbon = query("#viewer-ribbon-tools");
  const home = query(".studio-home");
  const click = async (expression, label) => {
    await until(() => evaluate("Boolean(" + expression + ")"), label);
    await evaluate("(" + expression + ").click()");
  };
  const back = async () => {
    await click(query(".studio-viewer-ribbon [role=toolbar] button"), "back button");
    await until(() => evaluate("Boolean(" + home + ")"), "return home");
  };
  const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor:1, mobile:false});
  const pointer = async (x, y) => {
    const pt = await evaluate("(()=>{const r=" + stage + ".getBoundingClientRect();return {x:r.x+r.width*" + x + ",y:r.y+r.height*" + y + "}})()");
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await cdp("Input.dispatchMouseEvent", {type, ...pt, button:type === "mouseMoved" ? "none" : "left", clickCount:1});
    }
  };
  const key = async (name, code) => {
    await cdp("Input.dispatchKeyEvent", {type:"keyDown", key:name, code:name, windowsVirtualKeyCode:code});
    await cdp("Input.dispatchKeyEvent", {type:"keyUp", key:name, code:name, windowsVirtualKeyCode:code});
  };
  const shapeCount = (shape) => evaluate(stage + ".querySelectorAll(" + JSON.stringify("svg.absolute > " + shape + '[stroke="#0d9488"]') + ").length");
  const upload = async (name, source, type) => {
    await evaluate("(()=>{const input=document.querySelector('input[type=file]');const files=new DataTransfer();files.items.add(new File([" + JSON.stringify(source) + "]," + JSON.stringify(name) + ",{type:" + JSON.stringify(type) + "}));input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));})()");
  };
  const drop = async (name, source) => {
    await evaluate("(()=>{const files=new DataTransfer();files.items.add(new File([" + JSON.stringify(source) + "]," + JSON.stringify(name) + "));document.querySelector('.app-shell').dispatchEvent(new DragEvent('drop',{dataTransfer:files,bubbles:true,cancelable:true}));})()");
  };
  const tab = async (label) => click(button(label, query(".studio-viewer-ribbon [role=tablist]")), label);
  const capture = async (name) => {
    await evaluate("Promise.all(document.querySelector('.studio-hero').getAnimations({subtree:true}).map(a=>a.finished)).then(()=>true)");
    const result = await cdp("Page.captureScreenshot", {format:"png"});
    fs.writeFileSync(path.join(root, ".wrangler", name), Buffer.from(result.data, "base64"));
  };

  await cdp("Runtime.enable");
  await cdp("Page.enable");
  await cdp("Browser.setDownloadBehavior", {behavior:"deny"});
  await size(1366, 900);
  await cdp("Page.navigate", {url});
  try {
    await until(() => evaluate("Boolean(" + home + ")"), "app home", 140);
  } catch (error) {
    console.error(await evaluate("({url: location.href,title:document.title,body:document.body?.innerText.slice(0,300)})"), errors);
    throw error;
  }
  assert.equal(await evaluate("document.documentElement.lang"), "en");
  assert.equal(await evaluate("document.documentElement.dir"), "ltr");
  assert.equal(await evaluate("document.title"),"CAD Studio");
  assert(await evaluate("document.querySelector('link[rel=icon]').href.includes('/icon.svg?v=15')"));
  if(process.argv.includes("--layout-proof") || process.argv.includes("--dwg-proof")){
    const ready=async expr=>until(()=>evaluate("Boolean("+expr+")"),expr,120);
    const set=async (css,v)=>evaluate(`(()=>{const el=document.querySelector('${css}');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,'${v}');
      el.dispatchEvent(new Event(el.tagName==='INPUT'?'input':'change',{bubbles:true}));})()`);
    const shot=async name=>{
      await pause(400);
      const result=await cdp("Page.captureScreenshot",{format:"png"});
      fs.writeFileSync(path.join(scratch,name+".png"),Buffer.from(result.data,"base64"));
    };
    const dwg=process.argv.includes("--dwg-proof");
    await evaluate("window.confirm=s=>(window.confirmed=s,true);window.prompt=s=>(window.asked=s,null)");
    if(dwg){
      const file=fs.readFileSync(path.join(scratch,"plot6b-line.dwg"));
      await evaluate(`(()=>{const files=new DataTransfer(),input=document.querySelector('input[type=file]');
        files.items.add(new File([Uint8Array.from(atob('${file.toString("base64")}'),c=>c.charCodeAt(0))],"Line.dwg"));
        input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      await ready(ribbon);
    }else{
      await shot("home-6b");await size(390,844);await shot("home-phone-6b");await size(1366,900);
      await upload("editable.dxf",sampleDxf,"application/dxf");
    }
    await ready(ribbon);await tab("View");
    await click(query("[data-cad-copy]"),"editable CAD");
    await pause(500);
    assert(await evaluate("Boolean(window.confirmed)"));
    if(dwg && await evaluate("Boolean(window.asked)")){
      console.log("PASS DWG requires explicit unit confirmation");return;
    }
    await ready(query("[data-draft-geometry] line"));
    const geometry=()=>evaluate("document.querySelector('[data-draft-geometry]').innerHTML");
    const original=await geometry();
    if(dwg){
      await shot("dwg-copy");
      assert.equal(await shapeCount("line"),1);
      await click(button("Line",ribbon),"edit DWG copy");
      const form=query('form[aria-label="Draw Line by Coordinates"]');
      await ready(form);
      await evaluate(`[...(${form}).querySelectorAll('input')].forEach((el,i)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,["0,0","300,400"][i]);el.dispatchEvent(new Event('input',{bubbles:true}))})`);
      await click(button("Draw Numeric Line",form),"append known line");
      await until(async()=>await shapeCount("line")===2,"new geometry");
      await tab("Export");
      await evaluate("window.copyDxf='';const origCopy=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type==='application/dxf')b.text().then(t=>window.copyDxf=t);return origCopy(b)}");
      await click(query("[data-cad-export]"),"export CAD copy");
      const text=await until(()=>evaluate("window.copyDxf"),"DWG to DXF");
      assert.equal(text.split("\nLINE\n").length,3);
      await back();await upload("converted.dxf",text,"application/dxf");
      await until(()=>evaluate("document.querySelector('[data-dxf-import-report] summary')?.textContent.includes('2 entities')"),"both DWG and added line");
      console.log("PASS binary DWG read, edit, DXF export and reopen");
      return;
    }
    assert.equal(await shapeCount("line"),2);
    const prepare=async()=>{
      await tab("Export");await click(button("Export Searchable PDF",ribbon),"PDF settings");
      await ready(query("[data-plot-submit]:enabled"));
    };
    await prepare();
    await set("[data-plot-paper]","A3");await set("[data-plot-scale]","fixed");
    await set('[data-plot-field="scale"]',5);
    await set("[data-layout-weight]","0.7");
    await click(query("[data-layout-mono]"),"mono");
    await click(query(".cad-plot summary"),"save layout");
    await set("[data-layout-name]","تنفيذ");await click(query("[data-layout-save]"),"save");
    await set("[data-layout-name]","تفاصيل");await click(query("[data-layout-copy]"),"copy");
    await ready(query("[data-layout-select] option:nth-child(3)"));
    await shot("layouts-6b");
    await key("Escape",27);
    await until(()=>evaluate("!document.querySelector('[data-plot-dialog]')"),"closed");
    assert.equal(await geometry(),original);
    await until(()=>evaluate("[...document.querySelectorAll('[role=status]')].some(e=>e.textContent==='Saved in this browser')"),"saved");
    await cdp("Page.reload");await click(query(".studio-drawing"),"reopen");
    await ready(query("[data-draft-geometry] line"));await prepare();
    await set("[data-layout-select]","تفاصيل");
    assert.equal(await evaluate("document.querySelector('[data-layout-weight]').value"),"0.7");
    assert(await evaluate("document.querySelector('[data-layout-mono]').checked"));
    assert.equal(await evaluate("document.querySelector('[data-plot-paper]').value"),"A3");
    assert.equal(await evaluate("document.querySelector('[data-plot-field=scale]').value"),"5");
    const capturePdf=async name=>{
      await evaluate(`(()=>{window.proofFile='';const orig=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){HTMLAnchorElement.prototype.click=orig;
        fetch(this.href).then(r=>r.blob()).then(b=>{const r=new FileReader();r.onload=()=>window.proofFile=r.result.split(",")[1];r.readAsDataURL(b)})}})()`);
      await click(query("[data-plot-submit]:enabled"),"download");
      const file=await until(()=>evaluate("window.proofFile"),"PDF file");
      fs.writeFileSync(path.join(scratch,name+".pdf"),Buffer.from(file,"base64"));
    };
    await capturePdf("weight-6b");
    await evaluate("window.copyDxf='';const origCopy=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type==='application/dxf')b.text().then(t=>window.copyDxf=t);return origCopy(b)}");
    await click(button("Export Drawing Entities",ribbon),"DXF");
    const text=await until(()=>evaluate("window.copyDxf"),"editable DXF export");
    assert.equal(text.split("\nLINE\n").length,3);
    await back();
    const {mixed,mixedExchange}=await import("./mixed-plot.mjs");
    fs.writeFileSync(path.join(scratch,"mixed.cadstudio"),mixed);
    await upload("mixed.cadstudio",mixed,"application/json");
    await ready(query("[data-draft-geometry] [data-block]"));
    await tab("Export");
    await evaluate("window.copyDxf=''");
    await click(button("Export Drawing Entities",ribbon),"export Arabic TEXT and MTEXT");
    const textDxf=await until(()=>evaluate("window.copyDxf"),"Arabic text DXF");
    fs.writeFileSync(path.join(scratch,"arabic-6z.dxf"),textDxf);
    assert(textDxf.includes("مَدْخَل CAD-42") && textDxf.includes("مدخل A-12\\P\\PLevel 02"));
    for(const name of ["fallback-6e","mixed-6d"]){
      if(name==="fallback-6e")await evaluate("window.realFetch=window.fetch;window.fetch=(url,...args)=>String(url).includes('NotoSansArabic')?Promise.reject(Error('font offline')):window.realFetch(url,...args)");
      await prepare();
      await set("[data-plot-window]","window");
      await set('[data-plot-field="window2"]',80);
      await click(query("[data-plot-accept]"),"approve partial viewport");
      await ready(query("[data-plot-submit]:enabled"));
      await capturePdf(name);
      await evaluate("window.fetch=window.realFetch");
    }
    await back();
    await upload("arabic-6z.dxf",textDxf,"application/dxf");
    await ready(query("[data-dxf-import-report]"));
    assert(await evaluate("document.querySelector('[data-dxf-import-report] summary').textContent.includes('9 entities')"));
    await back();
    await upload("compatibility.cadstudio",mixedExchange,"application/json");
    await ready(query("[data-dimension=x]"));
    await tab("Export");
    await evaluate("window.copyDxf=''");
    await click(button("Export Drawing Entities",ribbon),"export mixed DXF reference");
    const exchange=await until(()=>evaluate("window.copyDxf"),"mixed DXF reference");
    fs.writeFileSync(path.join(scratch,"compatibility-6t.dxf"),exchange);
    const DxfParser=(await import("dxf-parser")).default;
    const checked=new DxfParser().parseSync(exchange);
    assert.equal(checked.header.$INSUNITS,4);
    const dim=checked.entities.find(e=>e.type==="DIMENSION");
    assert.equal(dim.actualMeasurement,1000);
    assert.equal(checked.blocks[dim.block].entities.find(e=>e.type==="TEXT").text,"1000.00 mm");
    await prepare();
    await set("[data-plot-paper]","A3");
    await set("[data-plot-orientation]","landscape");
    await set("[data-plot-scale]","fixed");
    await set('[data-plot-field="scale"]',5);
    await ready(query("[data-plot-submit]:enabled"));
    await capturePdf("delivery-6y");
    await back();
    await upload("compatibility-6t.dxf",exchange,"application/dxf");
    await ready(query("[data-dxf-import-report]"));
    assert(await evaluate("document.querySelector('[data-dxf-import-report] summary').textContent.includes('10 entities')"));
    await tab("View");
    await click(button("Text Search",ribbon),"search Arabic DXF text");
    const searchField='input[placeholder*="C2"]';
    await set(searchField,"مدخل CAD-٤٢");
    await until(()=>evaluate(query(searchField)+".parentElement.textContent.includes('1/1')"),"match unvocalized Arabic and Arabic-Indic digits");
    await evaluate(`(() => {
      const original = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob) => {
        if (blob.type === "text/plain;charset=utf-8") void blob.text().then(text => {window.extractedCadText = text;});
        return original(blob);
      };
    })()`);
    await tab("Export");
    await click(button("Extract DXF Text",ribbon),"extract Arabic DXF text");
    const extractedText=await until(()=>evaluate("window.extractedCadText"),"DXF text download");
    assert(extractedText.includes("مَدْخَل CAD-42"));
    await back();
    await upload("page.pdf",samplePdf(true),"application/pdf");
    await ready(query("img[src^='data:image']"));await pause(450);
    await tab("View");await click(button("Line",ribbon),"PDF line");await pointer(.35,.35);await pointer(.65,.65);
    await ready(query("[data-draft-geometry] line"));
    await click(query('[aria-label="Next page"]'),"second PDF page");
    await ready(query('[aria-label="Previous page"]:enabled'));
    assert(!await evaluate("Boolean(document.querySelector('[data-draft-geometry] line'))"));
    await click(query('[aria-label="Previous page"]'),"first PDF page");
    await ready(query("[data-draft-geometry] line"));
    await tab("Export");await click(query("[data-page-pdf]"),"PDF edited page");
    await capturePdf("edited-page-6b");
    assert.deepEqual(errors,[]);
    console.log("PASS editable DXF, layout copy, restore, fixed scale, monochrome weight and edited PDF");
    return;
  }
  if(process.argv.includes("--plot-proof")){
    const sample=[0,"SECTION",2,"HEADER",9,"$ACADVER",1,"AC1021",9,"$INSUNITS",70,4,0,"ENDSEC",
      0,"SECTION",2,"ENTITIES",0,"HATCH",8,"0",420,0x2563eb,2,"SOLID",70,1,71,0,91,2,
      92,3,72,0,73,1,93,4,10,0,20,0,10,480,20,0,10,480,20,300,10,0,20,300,97,0,
      92,16,93,1,72,2,10,240,20,150,40,80,50,0,51,360,73,1,97,0,75,0,76,1,98,0,
      0,"TEXT",8,"0",10,240,20,145,40,15,1,"مخطط",0,"ENDSEC",0,"EOF"].join("\n");
    const submit=query("[data-plot-submit]:enabled");
    const set=async (key,v)=>evaluate(`(()=>{const el=document.querySelector('[data-plot-${key}]');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,'${v}');
      el.dispatchEvent(new Event(el.tagName==='INPUT'?'input':'change',{bubbles:true}));})()`);
    const confirm=async()=>until(()=>evaluate("Boolean("+submit+")"),"valid plot setup");
    const shot=async name=>{
      await pause(350);
      const result=await cdp("Page.captureScreenshot",{format:"png"});
      fs.writeFileSync(path.join(scratch,name+".png"),Buffer.from(result.data,"base64"));
    };
    await upload("reference.dxf",sample,"application/dxf");
    await until(()=>evaluate("Boolean(document.querySelector('[data-dxf-import-report]'))"),"reference loaded");
    await tab("Export");
    const state=()=>evaluate("document.querySelector('[data-draft-geometry]')?.innerHTML || ''");
    const before=await state();
    for(const [paper,direction,den] of [["A4","landscape","٣"],["A3","portrait","2"]]){
      await evaluate(`(()=>{window.proofFile="";const orig=HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click=function(){HTMLAnchorElement.prototype.click=orig;
          fetch(this.href).then(r=>r.blob()).then(b=>{const r=new FileReader();r.onload=()=>window.proofFile=r.result.split(",")[1];r.readAsDataURL(b)})}})()`);
      await click(button("Export Searchable PDF",ribbon),"open plot dialog");
      await confirm();
      await set("paper",paper);await set("orientation",direction);
      await set("scale","fixed");
      await set('field="scale"',1);
      assert(await evaluate("Boolean(document.querySelector('[data-plot-accept]')) && !"+submit));
      await click(query("[data-plot-accept]"),"acknowledge clipping");
      await confirm();
      await set('field="margin"',-1);
      assert(!await evaluate("Boolean("+submit+")"));
      await set('field="margin"',10);
      assert(!await evaluate("Boolean("+submit+")"));
      await set('field="scale"',den);
      await set("window","window");await set('field="window2"',80);
      assert(!await evaluate("Boolean("+submit+")"));
      await set("window","all");
      await confirm();await shot("plot-"+paper);
      await click(submit,"save scale proof");
      const file=await until(()=>evaluate("window.proofFile"),"scaled PDF");
      fs.writeFileSync(path.join(scratch,"plot-"+paper+".pdf"),Buffer.from(file,"base64"));
      assert.equal(await state(),before);
    }
    await back();
    await click(query('[aria-label="Change Language"]'),"Arabic");
    await click(query('[role="menuitemradio"][lang="ar"]'),"RTL");
    await size(390,844);
    await click(button("إنشاء مخطط جديد",home),"no units");
    await tab("تصدير");
    await click(button("طباعة / حفظ PDF",ribbon),"Arabic preview");
    await confirm();await shot("plot-phone");
    assert(await evaluate("document.querySelector('[data-plot-scale] option[value=fixed]').disabled"));
    assert(await evaluate("document.querySelector('[data-plot-dialog]').scrollWidth<=390"));
    await key("Escape",27);
    await until(()=>evaluate("!document.querySelector('[data-plot-dialog]')"),"cancel preview");
    assert.deepEqual(errors,[]);
    console.log("PASS A4/A3 viewport, clipping, scale, Arabic mobile, cancellation");
    return;
  }
  if(process.argv.includes("--ribbon-proof")){
    const shot=async name=>{
      await pause(450);
      const result=await cdp("Page.captureScreenshot",{format:"png"});
      fs.writeFileSync(path.join(root,".wrangler",name+".png"),Buffer.from(result.data,"base64"));
    };
    await size(454,674);
    const language=query('[aria-label="Change Language"]');
    const theme=()=>evaluate("document.documentElement.dataset.theme");
    const palette=()=>evaluate(String.raw`(()=>{
      const menu=document.querySelector('.language-menu'),home=document.querySelector('.studio-home');
      const luminance=color=>{
        const parts=color.match(/\d+/g).slice(0,3).map(x=>x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
        return parts[0]*.2126+parts[1]*.7152+parts[2]*.0722;
      };
      const light=getComputedStyle(home).backgroundImage.match(/rgb\([^)]*\)/g).map(luminance);
      const ratios=[...menu.querySelectorAll('button')].map(button=>{
        const fg=luminance(getComputedStyle(button).color);
        const bg=luminance(getComputedStyle(button.getAttribute('aria-checked')==='true'?button:menu).backgroundColor);
        return (Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05);
      });
      return {surface:Math.max(...light),menu:luminance(getComputedStyle(menu).backgroundColor),minContrast:Math.min(...ratios)};
    })()`);
    const toggle=()=>click(query('header.top-bar button[aria-label$=" Mode"],header.top-bar button[aria-label$=" mode"]'),"appearance");
    const flip=async desired=>{
      if(await theme()!==desired)await toggle();
      await until(async()=>await theme()===desired,"theme "+desired);
    };
    await click(query('button[aria-label="Appearance Settings"]'),"open appearance settings");
    const settingsTheme=query(".cad-settings label:nth-of-type(2) select");
    const settingsSection=query(".cad-settings label:first-of-type select");
    assert.equal(await evaluate(settingsSection+".options.length"),6);
    await evaluate(`(()=>{const field=${settingsTheme};field.value="auto";field.dispatchEvent(new Event("change",{bubbles:true}));})()`);
    assert.equal(await evaluate('localStorage.getItem("dwg-theme")'),"auto");
    await key("Escape",27);
    await until(()=>evaluate("!document.querySelector('.cad-settings[open]')"),"appearance settings close");
    const checkOpenFilePalette=async()=>assert(await evaluate(`(()=>{
      const open=getComputedStyle(document.querySelector('.top-bar .cad-file-action'));
      const create=getComputedStyle(document.querySelector('.studio-action--primary'));
      return open.backgroundImage===create.backgroundImage && open.color===create.color;
    })()`));
    await flip("light");
    await checkOpenFilePalette();
    await click(language,"day language");
    await shot("day-6t");
    const day=await palette();
    assert(day.surface<.86 && day.menu<.86 && day.minContrast>=4.5);
    await click(language,"close day menu");
    await flip("dark");
    await checkOpenFilePalette();
    await click(language,"night language");
    await shot("night-6t");
    const night=await palette();
    assert(night.surface<.06 && night.menu<.06 && night.minContrast>=4.5);
    await click(language,"close night menu");
    const buttonAppearance=await evaluate(`(()=>{
      const primary=getComputedStyle(document.querySelector('.studio-action--primary'));
      const secondary=getComputedStyle(document.querySelector('.studio-hero .studio-action:not(.studio-action--primary)'));
      return [primary.backgroundImage,secondary.backgroundColor,primary.boxShadow,secondary.boxShadow,primary.borderRadius,primary.minHeight];
    })()`);
    assert.deepEqual(buttonAppearance.slice(0,2),["linear-gradient(160deg, rgb(165, 220, 251), rgb(125, 211, 252) 55%, rgb(92, 198, 247))","rgb(27, 50, 74)"]);
    assert.notEqual(buttonAppearance[2],"none");
    assert.equal(buttonAppearance[3],"none");
    assert.deepEqual(buttonAppearance.slice(4),["15px","51px"]);
    await size(1366,900);
    await click(button("New Drawing",home),"blank");
    const nameStyle=await evaluate(`(()=>{
      const cad=getComputedStyle(document.querySelector('.cad-wordmark'));
      const studio=getComputedStyle(document.querySelector('.cad-wordmark .brand-studio'));
      const drawIcon=getComputedStyle(document.querySelector('[data-panel=draw] svg'));
      return [cad.color,studio.color,studio.backgroundImage,drawIcon.color];
    })()`);
    assert.deepEqual(nameStyle,["rgb(255, 255, 255)","rgb(87, 222, 207)","none","rgb(89, 221, 207)"]);
    assert(await evaluate("document.querySelector('.cad-wordmark img').src.endsWith('/icon.svg?v=15')"));
    await shot("workspace-en");
    const coverage={};
    for(const label of ["View","Measure","Markup","Export"]){
      await tab(label);
      coverage[label]=await evaluate("Object.fromEntries([...document.querySelectorAll('#viewer-ribbon-tools [data-panel]')].map(g=>[g.dataset.panel,g.querySelectorAll('button').length]))");
    }
    await tab("View");
    console.log("Native ribbon coverage", JSON.stringify(coverage));
    await evaluate("document.querySelector('[data-panel=display] button').scrollIntoView({block:'nearest',inline:'nearest'})");
    await click(button("Drawing Settings",ribbon),"open drawing settings");
    const gridSetting=query(".cad-settings label:nth-of-type(2) input");
    const gridBefore=await evaluate(gridSetting+".checked");
    await click(gridSetting,"toggle drawing grid");
    assert.equal(await evaluate("Boolean(document.querySelector('.cad-model-grid'))"),!gridBefore);
    await click(gridSetting,"restore drawing grid");
    await key("Escape",27);
    await until(()=>evaluate("!document.querySelector('.cad-settings[open]')"),"drawing settings close");
    const modelBackground=query('button[title="Toggle Drawing Background"]');
    await click(modelBackground,"light model");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('[data-model-space=light]')).backgroundColor"),"rgb(224, 229, 233)");
    await shot("day-model-6t");
    await click(modelBackground,"restore dark model");
    await back();
    await size(436,662);
    await click(query('#app-navigation button[title="Drawings"]'),"drawing library");
    await until(()=>evaluate("!!document.querySelector('.cad-library') && !document.querySelector('#viewer-ribbon-tools')"),"independent library");
    await shot("library-6f");
    await click(query('#app-navigation button[title="Viewer"]'),"resume active drawing");
    await until(()=>evaluate("!!document.querySelector('[data-model-space] .cad-model-grid')"),"model space");
    const modelBounds=()=>evaluate("document.querySelector('[data-model-space]').getBoundingClientRect().toJSON()");
    const beforeCommand=await modelBounds();
    await click(query(".cad-utilities button[aria-label=Layers]"),"mobile layers");
    const layerPalette=query("[data-native-layer-palette]");
    assert.deepEqual(await modelBounds(),beforeCommand);
    assert(await evaluate(layerPalette+".getBoundingClientRect().width<=320"));
    const beforeLayerWheel=await evaluate("document.querySelector('.cad-model-grid').style.backgroundSize");
    assert(await evaluate(layerPalette+".dispatchEvent(new WheelEvent('wheel',{deltaY:50,bubbles:true,cancelable:true}))"));
    assert.equal(await evaluate("document.querySelector('.cad-model-grid').style.backgroundSize"),beforeLayerWheel);
    await shot("layers-7a");
    await click(layerPalette+".querySelector('.cad-panel-close')","close mobile layers");
    await click(button("Line",ribbon),"mobile numeric input");
    const numeric=query('form[aria-label="Draw Line by Coordinates"]');
    await until(()=>evaluate("Boolean("+numeric+")"),"numeric panel displayed");
    await evaluate(numeric+'.querySelector(".cad-panel-close").focus()');
    assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"),"Close Numeric Input");
    await key("Enter",13);
    await until(()=>evaluate("!"+numeric),"close numeric input by keyboard");
    assert(!await evaluate("Boolean("+numeric+")"));
    assert.deepEqual(await modelBounds(),beforeCommand);
    assert(await evaluate(button("Line",ribbon)+'.getAttribute("aria-pressed")==="true"'));
    assert(!await evaluate("Boolean("+button("Finish",stage)+")"));
    await click(button("Line",ribbon),"reopen numeric input");
    await shot("numeric-7a");
    await click(numeric+'.querySelector(".cad-panel-close")',"hide numeric input");
    await click(button("Select and Pan",ribbon),"leave line tool");
    await click(query(".cad-command"),"mobile command");
    await shot("mobile-6f");
    assert.deepEqual(await modelBounds(),beforeCommand);
    assert(await evaluate("(()=>{const r=document.querySelector('[data-command-panel]').getBoundingClientRect();return r.width<=310 && r.left>=0 && r.right<=innerWidth})()"));
    assert(await evaluate("document.querySelectorAll('[data-command-panel] [data-cad-command]').length>=29"));
    await click(query(".cad-command"),"hide mobile command");
    await size(1366,900);
    await pause(350);
    const fold=query("[data-fold-ribbon]");
    const ribbonSize=()=>evaluate(query(".studio-viewer-ribbon")+".offsetHeight");
    const expanded=await ribbonSize();
    await click(fold,"fold");
    assert((await ribbonSize())<expanded-60);
    await click(query(".cad-command"),"commands with collapsed ribbon");
    await until(()=>evaluate("Boolean(document.querySelector('[data-cad-command]'))"),"quick commands");
    await key("Escape",27);
    await click(fold,"restore ribbon");
    await pause(300);
    assert.equal(await ribbonSize(),expanded);
    await click(query('[data-page="end"]'),"show last panels");
    await until(()=>evaluate("Math.abs("+ribbon+".scrollLeft)>20"),"scroll English");
    await click(query('[data-page="start"]'),"first tools");
    await pause(500);
    await tab("Measure");
    await shot("workspace-measure");
    await tab("View");
    await back();
    for(const mode of ["drawArc","drawEllipse","drawPolyline"]){
      await click(query("[data-launch="+mode+"]"),mode);
      await until(()=>evaluate("Boolean(document.querySelector('[data-panel=draw] button[aria-pressed=true]'))"),"active "+mode);
      await back();
    }
    await click(button("New Drawing",home),"reopen drawing");
    await back();
    await click(query('[aria-label="Change Language"]'),"switch");
    await click(query('[role="menuitemradio"][lang="ar"]'),"Arabic");
    await until(()=>evaluate("document.documentElement.dir==='rtl'"),"RTL");
    await click(button("إنشاء مخطط جديد",home),"blank ar");
    await shot("workspace-ar");
    const panel=await cdp("Page.captureScreenshot",{format:"png",clip:{x:0,y:0,width:1366,height:180,scale:1}});
    fs.writeFileSync(path.join(root,".wrangler","cad-studio-ribbon-ar.png"),Buffer.from(panel.data,"base64"));
    await size(390,844);
    await shot("workspace-mobile");
    assert(await evaluate("document.documentElement.scrollWidth<=390"));
    await click(query('[data-page="end"]'),"Arabic tools");
    await until(()=>evaluate(ribbon+".scrollLeft < -40"),"RTL scroll");
    const snap=query('[data-panel="snap"] button[aria-label="التقاط التقاطع"]');
    assert.equal(await evaluate(snap+".textContent.trim()"),"التقاط التقاطع");
    const snapBefore=await evaluate(snap+".getAttribute('aria-pressed')");
    await click(snap,"toggle labeled intersection snap");
    assert.notEqual(await evaluate(snap+".getAttribute('aria-pressed')"),snapBefore);
    await click(snap,"restore intersection snap");
    await evaluate(snap+".scrollIntoView({block:'nearest',inline:'end',behavior:'instant'})");
    await shot("snap-6y-rtl");
    await click(query(".cad-command"),"floating Arabic commands");
    await shot("commands-6y-rtl");
    assert(await evaluate("document.querySelector('[data-command-panel]').getBoundingClientRect().left<30"));
    await click(query(".cad-command"),"close Arabic commands");
    await click(fold,"mobile fold");
    assert(await evaluate(ribbon+".offsetHeight===0"));
    await click(fold,"restore");
    console.log("PASS RTL/LTR paging, fold, quick commands, home shortcuts and mobile workspace");
    assert.deepEqual(errors,[]);
    return;
  }
  if (process.argv.includes("--benchmark-text")) {
    const startup=await evaluate("performance.now()");
    await click(button("New Drawing",home),"blank");
    await click(button("Multiline Text",ribbon),"MTEXT");
    await pause(350);
    await pointer(.3,.3);
    await until(()=>evaluate("Boolean(document.querySelector('[data-text-editor] textarea'))"),"editor");
    const result=await evaluate(`(async()=>{
      const node=document.querySelector('[data-text-editor] textarea');
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const timings=[],frames=[];
      for(let i=0;i<25;i++){
        const start=await frame(), now=performance.now();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(node,"مِقْطَعٌ عَرَبِيّ CAD-42 مدخل ١٢ ".repeat(40)+i);
        node.dispatchEvent(new Event("input",{bubbles:true}));
        await Promise.resolve();
        void node.closest("form").offsetHeight;
        timings.push(performance.now()-now);
        frames.push((await frame())-start);
      }
      const median=a=>a.slice(5).sort((a,b)=>a-b)[10];
      return {inputMs:median(timings),frameMs:median(frames),length:node.value.length};
    })()`);
    console.log({startup,...result,heapMiB:(await cdp("Runtime.getHeapUsage")).usedSize/1048576});
    assert.deepEqual(errors,[]);
    return;
  }
  if (process.argv.includes("--benchmark-mvp")) {
    const runBenchmark = require("./benchmark-native-mvp.cjs");
    await runBenchmark({ evaluate, until, click, button, ribbon, back, home, cdp });
    assert.deepEqual(errors, []);
    return;
  }
  await evaluate("document.querySelector('input[type=file]').click=()=>window.openFileCalled=true");
  await click(button("Open File", home), "open file action");
  assert.equal(await evaluate("window.openFileCalled"), true);
  await capture("cad-acceptance-desktop.png");
  await click(button("New Drawing", home), "new drawing");
  await until(() => evaluate("Boolean(" + stage + ")"), "blank stage");
  const toolGroups = query(".studio-viewer-ribbon details:has(> summary)");
  await click(`${toolGroups}.querySelector("summary")`, "open tool groups");
  await click(button("Draw",toolGroups), "jump to the drawing tools");
  await until(() => evaluate(`!${toolGroups}.open && Boolean(document.activeElement.closest('[data-panel="draw"]'))`), "drawing group receives focus");
  assert.equal(await shapeCount("line"), 0);
  assert.equal(await evaluate(button("Line", ribbon) + ".getAttribute('aria-pressed')"), "false");
  await back();
  console.log("PASS English home and generic blank drawing");

  for (const [tool, shape] of [["Line","line"], ["Rectangle","rect"], ["Circle","circle"]]) {
    await click(button(tool, home), tool + " shortcut");
    await until(() => evaluate("Boolean(" + stage + ")"), tool + " stage");
    await until(() => evaluate(button(tool, ribbon) + "?.getAttribute('aria-pressed') === 'true'"), tool + " active");
    assert.equal(await shapeCount(shape), 0);
    await pointer(0.31, 0.34);
    await key("Escape", 27);
    await pointer(0.48, 0.38);
    assert.equal(await shapeCount(shape), 0, tool + " cancels the first point");
    if (tool !== "Line") {
      const next = await evaluate(`(()=>{const bounds=${stage}.getBoundingClientRect();return {x:bounds.left+bounds.width*.60,y:bounds.top+bounds.height*.57}})()`);
      await cdp("Input.dispatchMouseEvent",{type:"mouseMoved",...next});
      await until(()=>evaluate(`Boolean(document.querySelector('[data-shape-preview] ${shape}') && document.querySelector('[data-draft-crosshair]'))`),tool+" cursor and live shape");
      assert(await evaluate(`(()=>{
        const bounds=${stage}.getBoundingClientRect();
        const crosshair=document.querySelector('[data-draft-crosshair]').transform.baseVal.getItem(0).matrix;
        const preview=document.querySelector('[data-shape-preview] ${shape}');
        if(Math.hypot(bounds.left+crosshair.e-${next.x},bounds.top+crosshair.f-${next.y})>1)return false;
        return ${JSON.stringify(shape)}==="circle"
          ? Math.abs(Math.hypot(crosshair.e-preview.cx.baseVal.value,crosshair.f-preview.cy.baseVal.value)-preview.r.baseVal.value)<1
          : Math.hypot(crosshair.e-preview.x.baseVal.value-preview.width.baseVal.value,crosshair.f-preview.y.baseVal.value-preview.height.baseVal.value)<1;
      })()`));
    }
    await pointer(0.60, 0.57);
    await until(() => shapeCount(shape), tool + " entity");
    assert.equal(await shapeCount(shape), 1);
    await back();
    console.log("PASS draw and cancel " + tool);
  }
  assert.equal(await evaluate("document.querySelectorAll('.studio-drawing').length"), 4);
  await click(query(".studio-drawings li:nth-child(2) button"), "reopen first line");
  await until(() => evaluate("Boolean(" + stage + ")"), "reopened stage");
  assert.equal(await shapeCount("line"), 1);
  assert.equal(await shapeCount("circle"), 0);
  await click(button("Undo Drawing Edit", ribbon), "undo line after reopening the draft");
  await until(async () => (await shapeCount("line")) === 0, "line removed by undo");
  await back();
  await click(query(".studio-drawings li:nth-child(4) button"), "open independent circle draft");
  await until(() => evaluate("Boolean(" + stage + ")"), "circle stage");
  assert.equal(await shapeCount("circle"), 1);
  assert.equal(await evaluate(button("Redo Drawing Edit", ribbon) + ".disabled"), true);
  await back();
  await click(query(".studio-drawings li:nth-child(2) button"), "return to the undone line");
  await until(() => evaluate("Boolean(" + stage + ")"), "line draft stage");
  await cdp("Input.dispatchKeyEvent", {type:"keyDown", key:"y", code:"KeyY", windowsVirtualKeyCode:89, modifiers:2});
  await cdp("Input.dispatchKeyEvent", {type:"keyUp", key:"y", code:"KeyY", windowsVirtualKeyCode:89, modifiers:2});
  await until(() => shapeCount("line"), "keyboard redo restores the line");
  assert.equal(await shapeCount("line"), 1);
  console.log("PASS document undo and keyboard redo after switching drafts; neighboring draft unaffected");
  await tab("Export");
  await evaluate("window.cadExport='';const original=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/dxf')blob.text().then(v=>window.cadExport=v);return original(blob)};");
  await click(button("Export Drawing Entities", ribbon), "export drawing");
  assert.match(await until(() => evaluate("window.cadExport"), "DXF download"), /\nLINE\n/);
  await back();
  console.log("PASS four independent drafts, reopen with geometry, export DXF");

  await click(query('[aria-label="Change Language"]'), "language switch");
  await click(query('[role="menuitemradio"][lang="ar"]'), "Arabic");
  await until(() => evaluate("document.documentElement.dir === 'rtl'"), "RTL");
  await size(390, 844);
  await cdp("Emulation.setEmulatedMedia", {features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  assert.equal(await evaluate("document.documentElement.lang"), "ar");
  assert.equal(await evaluate("document.title"),"CAD Studio — مُصمّم المخططات");
  const narrow = await evaluate("(()=>{const home=document.querySelector('.studio-home');const tools=document.querySelector('.studio-tools');return {noOverflow:home.scrollWidth<=home.clientWidth+1,columns:getComputedStyle(tools).gridTemplateColumns.split(' ').length,animation:getComputedStyle(document.querySelector('.studio-hero')).animationName}})()");
  assert.deepEqual(narrow, {noOverflow:true,columns:1,animation:"none"});
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.sidebar-panels')).visibility"), "hidden");
  assert(await evaluate("document.querySelector('.nav-sidebar').getBoundingClientRect().bottom <= document.querySelector('.studio-home').getBoundingClientRect().top + 1"));
  const arabicNew = button("إنشاء مخطط جديد", home);
  assert.equal(await evaluate("getComputedStyle("+arabicNew+").backgroundImage"),
    "linear-gradient(160deg, rgb(165, 220, 251), rgb(125, 211, 252) 55%, rgb(92, 198, 247))");
  assert.equal(await evaluate("getComputedStyle("+arabicNew+",'::after').content"),"none");
  assert.equal(await evaluate("getComputedStyle("+arabicNew+").transitionProperty"),"none");
  assert(await evaluate("(()=>{const b=" + arabicNew + ";const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()"));
  await capture("cad-acceptance-mobile-ar.png");
  await click(button("خط", home), "Arabic line shortcut");
  await until(() => evaluate("Boolean(" + stage + ")"), "Arabic stage");
  await click(button("مقارنة المخطط", ribbon), "Arabic comparison button");
  const arabicComparison = query('dialog[aria-label="مقارنة المخطط"]');
  await until(() => evaluate(`Boolean(${arabicComparison}?.open)`), "Arabic comparison dialog");
  assert.equal(await evaluate(`getComputedStyle(${arabicComparison}).direction`), "rtl");
  assert(await evaluate(`${arabicComparison}.textContent.includes("السماحية بالمليمتر")`));
  await key("Escape", 27);
  await until(() => evaluate(`!${arabicComparison}`), "cancel Arabic comparison");
  await back();
  console.log("PASS Arabic RTL, 390px responsive layout, reduced motion, Arabic shortcut");

  await size(1366, 900);
  await click(query('[aria-label="تغيير اللغة"]'), "change back to English");
  await click(query('[role="menuitemradio"][dir="ltr"]'), "English");
  await upload("acceptance-plan.dxf", sampleDxf, "application/dxf");
  await until(() => evaluate("Boolean(" + stage + ") && Boolean(" + stage + ".querySelector('canvas'))"), "DXF canvas");
  await click(query("[data-dxf-import-report] summary"), "DXF import report");
  assert(await evaluate("document.querySelector('[data-dxf-import-report]').innerText.includes('AC1015')"));
  assert(await evaluate("document.querySelector('[data-dxf-import-report]').innerText.includes('utf-8')"));
  for (const [name, content, notice] of [
    ["invalid.dxf", "Ordinary text", "No valid text DXF structure"],
    ["binary.dxf", "AutoCAD Binary DXF\r\n\x1a\x00", "This is a binary DXF"],
    ["renamed.dxf", "AC1015\x00", "The file contains DWG data"],
    ["invalid-number.dxf", sampleDxf.replace("\n1000\n", "\n1e999\n"), "invalid or out-of-range geometry"],
  ]) {
    await drop(name, content);
    await until(() => evaluate("document.querySelector('.toast-container').innerText.includes(" + JSON.stringify(notice) + ")"), name + " rejection");
    assert(await evaluate("Boolean(" + stage + ".querySelector('canvas'))"));
    assert(await evaluate("document.querySelector('[data-dxf-import-report]').innerText.includes('AC1015')"));
    assert(!await evaluate("(localStorage.getItem('dwg_fastview_ar_saved_drawings_meta_v1') || '').includes(" + JSON.stringify(name) + ")"));
  }
  console.log("PASS DXF worker diagnostics and four rejected inputs leave the current drawing and saved list intact");

  await evaluate("(()=>{const files=new DataTransfer();files.items.add(new File([new Uint8Array(32*1024*1024+1)],'oversize.dxf'));document.querySelector('.app-shell').dispatchEvent(new DragEvent('drop',{dataTransfer:files,bubbles:true,cancelable:true}));})()");
  await until(() => evaluate("document.querySelector('.toast-container').innerText.includes('32 MiB limit')"), "reject oversized DXF");
  assert(await evaluate("Boolean(" + stage + ".querySelector('canvas'))"));
  await evaluate("window.NativeCadWorker=window.Worker;window.Worker=class extends window.NativeCadWorker{postMessage(...args){window.setTimeout(()=>super.postMessage(...args),350)}}");
  await drop("cancelled.dxf", sampleDxf);
  await click(button("Cancel", query(".toast-container")), "cancel pending DXF worker");
  await until(() => evaluate("document.querySelector('.toast-container').innerText.includes('DXF import cancelled')"), "cancelled status");
  await evaluate("window.Worker=window.NativeCadWorker");
  assert(await evaluate("Boolean(" + stage + ".querySelector('canvas'))"));

  await evaluate("window.NativeCadSetTimeout=window.setTimeout;window.setTimeout=(callback,delay,...args)=>window.NativeCadSetTimeout(callback,delay===15000?120:delay,...args);window.Worker=class extends window.NativeCadWorker{postMessage(){}}");
  await drop("timed-out.dxf", sampleDxf);
  await until(() => evaluate("document.querySelector('.toast-container').innerText.includes('DXF parsing timed out')"), "worker deadline");
  await evaluate("window.Worker=window.NativeCadWorker;window.setTimeout=window.NativeCadSetTimeout");
  assert(await evaluate("Boolean(" + stage + ".querySelector('canvas'))"));
  await back();
  assert(await evaluate("document.querySelector('.studio-drawings').innerText.includes('acceptance-plan')"));
  assert(!await evaluate("/cancelled|timed-out/.test(document.querySelector('.studio-drawings').innerText)"));
  console.log("PASS DXF upload, size rejection, cancellation and simulated worker deadline without committing interrupted imports");

  const partialDxf = sampleDxf.replace(/0\nENDSEC\n0\nEOF$/, "0\nIMAGE\n10\n0\n20\n0\n0\nENDSEC");
  await upload("partial.dxf", partialDxf, "application/dxf");
  await until(() => evaluate("Boolean(document.querySelector('[data-dxf-import-report]'))"), "recover readable DXF records");
  await click(query("[data-dxf-import-report] summary"), "partial DXF import report");
  assert(await evaluate("document.querySelector('[data-dxf-import-report]').innerText.includes('1 unsupported')"));
  assert(await evaluate("document.querySelector('[data-dxf-import-report]').innerText.includes('This file is incomplete')"));
  await back();
  console.log("PASS partial DXF shows readable geometry and explicit unsupported/truncation notices");

  await upload("acceptance-plan.pdf", samplePdf(), "application/pdf");
  await until(() => evaluate("Boolean(" + stage + ") && [..." + stage + ".querySelectorAll('img')].some(i=>i.complete&&i.naturalWidth>0)"), "PDF renders", 110);
  await tab("Measure");
  await click(button("Distance", ribbon), "distance tool");
  await pointer(0.36, 0.37);
  await pointer(0.59, 0.37);
  console.log("PASS PDF upload and rendering");
  await until(() => evaluate("Boolean(" + button("Add to Table", query(".qto-measurement-dock")) + ")"), "distance finishes automatically after 2 points");
  await click(button("Add to Table", query(".qto-measurement-dock")), "save distance");
  await back();
  assert(await evaluate("[...document.querySelectorAll('.studio-drawing')].some(b=>b.innerText.includes('acceptance-plan')&&/1 measurement/i.test(b.innerText))"));
  console.log("PASS two-point distance, saved to the correct drawing, no runtime errors");

  const saved = () => until(() => evaluate("[...document.querySelectorAll('[role=status]')].some(e=>e.textContent==='Saved in this browser')"), "local save completes");
  const saveStatus = "document.querySelector('.studio-viewer-ribbon').nextElementSibling.querySelector('[role=status]')";
  const nameSelector = (id, documentName = "document") =>
    "[..." + documentName + ".querySelectorAll('.studio-drawing')].find(b=>b.textContent.includes(" + JSON.stringify(id.slice(8,16).toUpperCase()) + "))";
  const reloadHome = async () => {
    await cdp("Page.reload");
    await until(() => evaluate("Boolean(" + home + ")"), "reload to home");
  };
  const readLocal = (id) => evaluate("new Promise((resolve,reject)=>{const q=indexedDB.open('cad-studio-native-drawings',1);q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result;const tx=db.transaction('drafts');const get=tx.objectStore('drafts').get(" + JSON.stringify(id) + ");get.onsuccess=()=>resolve(get.result);tx.oncomplete=()=>db.close()}})");
  await click(button("Line", home), "create a native drawing");
  await until(() => evaluate("Boolean(" + stage + ")"), "new native canvas");
  await pointer(0.33, 0.38);
  await pointer(0.55, 0.52);
  await until(() => shapeCount("line"), "native line");
  await saved();
  await evaluate("window.nativeDownload='';const originalNative=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/json') blob.text().then(v=>window.nativeDownload=v);return originalNative(blob)}");
  await click(button("Save Drawing File"), "export the native drawing");
  const native = await until(() => evaluate("window.nativeDownload"), "native download contains JSON");
  const { document: downloaded, version } = JSON.parse(native);
  const id = downloaded.id;
  assert.equal(version, 1);
  assert.equal(downloaded.entities.length, 1);
  assert.equal(JSON.parse((await readLocal(id)).current).document.entities[0].id, downloaded.entities[0].id);
  await reloadHome();
  await click(nameSelector(id), "reopen autosaved native drawing");
  await until(() => evaluate("Boolean(" + stage + ")"), "restored native canvas");
  assert.equal(await shapeCount("line"), 1);
  await back();
  const count = await evaluate("document.querySelectorAll('.studio-drawing').length");
  await upload("truncated.cadstudio", native.slice(0, 40), "application/json");
  await until(() => evaluate("document.body.innerText.includes('Invalid CAD Studio file')"), "reject truncated native file");
  await upload("future.cadstudio", JSON.stringify({...JSON.parse(native), version:999}), "application/json");
  await until(() => evaluate("document.body.innerText.includes('Unsupported drawing file version')"), "reject future snapshot version");
  assert.equal(await evaluate("document.querySelectorAll('.studio-drawing').length"), count);
  await upload("backup.cadstudio", native, "application/json");
  await until(() => evaluate("Boolean(" + stage + ")"), "open native file into independent copy");
  assert.equal(await shapeCount("line"), 1);
  await saved();
  await back();
  assert.equal(await evaluate("document.querySelectorAll('.studio-drawing').length"), count + 1);
  console.log("PASS native file download, reopening after reload, malformed/future file rejection, and import as a copy");

  await click(nameSelector(id), "restore original before storage failure");
  await until(() => evaluate("Boolean(" + stage + ")"), "canvas for storage failure");
  await evaluate("window.originalPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){if(this.name==='drafts'){this.transaction.abort();return}return window.originalPut.apply(this,args)}");
  await click(button("Line", ribbon), "line tool for simulated save failure");
  await pointer(0.36, 0.48);
  await pointer(0.52, 0.59);
  await until(() => evaluate(saveStatus + ".textContent==='Could not save the local draft'"), "failed save status");
  assert.equal(await shapeCount("line"), 2);
  assert.equal(JSON.parse((await readLocal(id)).current).document.entities.length, 1);
  await evaluate("IDBObjectStore.prototype.put=window.originalPut");
  await click(button("Retry Save"), "retry native save");
  await saved();
  const installed = await readLocal(id);
  assert.equal(JSON.parse(installed.current).document.entities.length, 2);
  assert.equal(JSON.parse(installed.previous).document.entities.length, 1);
  console.log("PASS aborted write preserves last saved revision and permits retry");

  await evaluate("window.peer=window.open(location.origin,'cad-peer');Boolean(window.peer)");
  await until(() => evaluate("Boolean(window.peer?.document?.querySelector('.studio-home'))"), "second tab loaded");
  await click(nameSelector(id, "window.peer.document"), "second tab opens same draft");
  const peerStage = "window.peer.document.querySelector('[aria-label=\"Drawing Canvas\"]')";
  await until(() => evaluate("Boolean(" + peerStage + ")"), "second tab canvas");
  await click(button("Line", "window.peer.document.querySelector('#viewer-ribbon-tools')"), "line tool in second tab");
  for (const x of [0.28, 0.50]) {
    await evaluate("(()=>{const el=" + peerStage + ";const r=el.getBoundingClientRect();el.dispatchEvent(new window.peer.MouseEvent('click',{bubbles:true,clientX:r.left+r.width*" + x + ",clientY:r.top+r.height*.44}));})()");
  }
  const peerCommit = await until(async () => {
    const candidate = await readLocal(id);
    return JSON.parse(candidate.current).document.entities.length === 3 && candidate;
  }, "second tab commits its revision");
  await cdp("Page.bringToFront");
  await pointer(0.30, 0.63);
  await pointer(0.49, 0.72);
  await until(() => evaluate(saveStatus + ".textContent==='Another tab saved a different version'"), "first tab reports concurrent edit");
  assert.equal(await shapeCount("line"), 3);
  const committed = await readLocal(id);
  const installedPeer = JSON.parse(committed.current);
  assert.equal(installedPeer.document.entities.length, 3);
  assert.equal(committed.current, peerCommit.current);
  await evaluate("window.peer.close()");
  console.log("PASS independent tabs conflict without replacing the committed drawing");

  await evaluate("new Promise((resolve,reject)=>{const q=indexedDB.open('cad-studio-native-drawings',1);q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result;const tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').put(" + JSON.stringify({...committed, current:"{"}) + ");tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=()=>reject(tx.error)}})");
  await reloadHome();
  await until(() => evaluate("/Recovered 1 drawing/i.test(document.body.innerText)"), "restored the previous valid revision");
  await click(nameSelector(id), "open recovered revision");
  await until(() => evaluate("Boolean(" + stage + ")"), "recovered canvas");
  assert.equal(await shapeCount("line"), 2);
  await saved();
  assert.equal(JSON.parse((await readLocal(id)).current).document.entities.length, 2);
  assert.deepEqual(errors, []);
  console.log("PASS backup recovery after a corrupted current record, with no runtime errors");

  await back();
  await click(button("Line", home), "create engineering drawing");
  const numericForm = query('form[aria-label="Draw Line by Coordinates"]');
  const unitsSelect = "document.querySelector('select:has(option[value=unitless])')";
  await until(() => evaluate(`Boolean(${numericForm})`), "numeric entry appears");
  const setUnits = (unit) => evaluate(`(s=>{s.value='${unit}';s.dispatchEvent(new Event('change',{bubbles:true}));return true})(${unitsSelect})`);
  const enterLine = async (start, end) => {
    await evaluate(`[...(${numericForm}).querySelectorAll('input')].forEach((el,i)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify([start,end])}[i]);el.dispatchEvent(new Event('input',{bubbles:true}))})`);
    await click(button("Draw Numeric Line", numericForm), "submit numeric coordinates");
  };
  const lengthText = () => evaluate(`${numericForm}?.querySelector('output bdi')?.textContent`);
  await setUnits("mm");
  await enterLine("0,0", "300,400");
  await until(async () => (await lengthText()) === "500 mm", "500 mm absolute line");
  await enterLine("٠،٠", "@−٣٠٠،−٤٠٠");
  await until(async () => (await shapeCount("line")) === 2, "relative Arabic line");
  assert.equal(await lengthText(), "500 mm");
  await enterLine("0,0", "@0,0");
  await until(() => evaluate(`Boolean(${numericForm}.querySelector('[role=alert]'))`), "reject zero-length input");
  assert.equal(await shapeCount("line"), 2);
  await click(button("Undo Drawing Edit", ribbon), "undo numeric line");
  await until(async () => (await shapeCount("line")) === 1, "numeric undo removes one line");
  await click(button("Redo Drawing Edit", ribbon), "redo numeric line");
  await until(async () => (await shapeCount("line")) === 2, "numeric redo");
  await saved();
  await evaluate("window.nativeDownload='';const originalNumeric=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/json')blob.text().then(v=>window.nativeDownload=v);return originalNumeric(blob)}");
  await click(button("Save Drawing File"), "save engineering native file");
  const precise = JSON.parse(await until(() => evaluate("window.nativeDownload"), "engineering snapshot"));
  assert.equal(precise.version, 2);
  assert.equal(precise.document.units, "mm");
  await reloadHome();
  await click(nameSelector(precise.document.id), "reopen precise drawing");
  await until(async () => (await shapeCount("line")) === 2, "reopened numeric lines");
  await click(button("Line", ribbon), "reopen numeric controls");
  await until(async () => (await lengthText()) === "500 mm", "reopened physical distance");
  await setUnits("cm");
  await until(async () => (await lengthText()) === "50 cm", "same distance converted to centimeters");
  await saved();
  assert.deepEqual(JSON.parse((await readLocal(precise.document.id)).current).document.entities, precise.document.entities);
  const comparisonDialog = query('dialog[aria-label="Compare Drawing"]');
  await click(button("Compare Drawing", ribbon), "open local comparison");
  await until(() => evaluate(`Boolean(${comparisonDialog}?.open)`), "comparison dialog");
  const reference = JSON.parse(JSON.stringify(precise));
  reference.document.entities.pop();
  await evaluate(`(()=>{
    const input=${comparisonDialog}.querySelector('input[type=file]');
    const data=new DataTransfer();
    data.items.add(new File([${JSON.stringify(JSON.stringify(reference))}],"reference.cadstudio"));
    input.files=data.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
  })()`);
  await click(button("Compare revisions", comparisonDialog), "require explicit tolerance");
  await until(() => evaluate(`${comparisonDialog}.querySelector('[role=alert]')?.textContent.includes("positive tolerance")`), "missing tolerance error");
  await evaluate(`(()=>{
    const field=${comparisonDialog}.querySelector('[inputmode=decimal]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,"٠٫٢٥");
    field.dispatchEvent(new Event("input",{bubbles:true}));
  })()`);
  await click(button("Compare revisions", comparisonDialog), "compare the local reference");
  await until(() => evaluate(`${comparisonDialog}.textContent.includes("Added 1 · Removed 0 · Modified 0 · Within tolerance 1")`), "matching comparison counts");
  await size(390, 844);
  await until(() => evaluate(`${comparisonDialog}.getBoundingClientRect().width < innerWidth`), "comparison fits mobile");
  await key("Escape", 27);
  await until(() => evaluate(`!${comparisonDialog}`), "cancel comparison");
  await size(1366, 900);
  assert.deepEqual(JSON.parse((await readLocal(precise.document.id)).current).document.entities, precise.document.entities);
  await tab("Export");
  await evaluate("window.engineeringDxf='';const originalDxf=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/dxf')blob.text().then(v=>window.engineeringDxf=v);return originalDxf(blob)}");
  await click(button("Export Drawing Entities", ribbon), "export physical geometry");
  const engineeringDxf = await until(() => evaluate("window.engineeringDxf"), "engineering DXF");
  assert.match(engineeringDxf, /\n\$INSUNITS\n70\n5\n/);
  const ends = [...engineeringDxf.matchAll(/\n11\n([^\n]+)\n21\n([^\n]+)\n/g)]
    .map(([, x, y]) => [Number(x), Number(y)].map((n) => Number(n.toPrecision(12))));
  assert.deepEqual(ends, [[30, 40], [-30, -40]]);
  console.log("PASS precise absolute and relative lines, Arabic coordinates, invalid input, undo/redo, saved units, and reopening");

  await tab("View");
  const svg = query("[data-draft-geometry]");
  const svgPoint = (x, y) => evaluate(`(()=>{const p=new DOMPoint(${x},${y}).matrixTransform(${svg}.getScreenCTM());return {x:p.x,y:p.y}})()`);
  const mouse = (type, pt, held = false) => cdp("Input.dispatchMouseEvent", {
    type, ...pt, button: type === "mouseMoved" ? "none" : "left",
    buttons: held ? 1 : 0, clickCount: 1,
  });
  const drag = async (from, to) => {
    await mouse("mouseMoved", from);
    await mouse("mousePressed", from, true);
    await mouse("mouseMoved", to, true);
    await mouse("mouseReleased", to);
  };
  const clickPoint = async (pt) => {
    await mouse("mouseMoved", pt);
    await mouse("mousePressed", pt, true);
    await mouse("mouseReleased", pt);
  };
  const selected = () => evaluate(`${svg}.querySelectorAll('line[stroke="#f59e0b"]').length`);
  await click(button("Select and Pan", ribbon), "select tool");
  await pause(200);
  const clickLocation = await svgPoint(650, 150);
  assert(await evaluate(`Boolean(document.elementFromPoint(${clickLocation.x},${clickLocation.y})?.closest('[aria-label="Drawing Canvas"]'))`), `selection click outside drawing canvas: ${JSON.stringify(clickLocation)}`);
  await clickPoint(clickLocation);
  await until(async () => (await selected()) === 1, "single geometry selection", 18);
  await click(button("Window selection", ribbon), "window selection tool");
  await pause(200);
  const topRight = await svgPoint(800, -50), bottomLeft = await svgPoint(200, 750);
  await drag({ x: bottomLeft.x - 24, y: topRight.y - 24 }, { x: topRight.x + 24, y: bottomLeft.y + 24 });
  await until(async () => (await selected()) === 2, "contain both lines in the selection window", 18);
  await click(button("Layers", ribbon), "open native layers");
  const layerPanel = query('section[aria-label="Drawing layers"]');
  await until(() => evaluate(`Boolean(${layerPanel})`), "native layers panel");
  await evaluate(`(el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Walls');el.dispatchEvent(new Event('input',{bubbles:true}))})(${layerPanel}.querySelector('input'))`);
  await click(button("Add Layer", layerPanel), "create active Walls layer");
  await until(() => evaluate(`Boolean(${layerPanel}.querySelector('[data-drawing-layer="Walls"] [aria-pressed="true"]'))`), "Walls is active");
  await click(`${layerPanel}.querySelector('button[aria-label="Close"]')`, "close layers panel");
  await click(button("Select and Pan", ribbon), "pan precise drawing");
  const origin = await svgPoint(500, 350);
  const spanBeforeZoom = (await svgPoint(650, 150)).x - origin.x;
  await cdp("Input.dispatchMouseEvent", {type:"mouseWheel", ...origin, deltaX:0, deltaY:-70});
  await until(async () => (await svgPoint(650, 150)).x - (await svgPoint(500, 350)).x > spanBeforeZoom + 2, "zoomed drawing");
  const panFrom = await svgPoint(500, 350);
  await drag(panFrom, {x:panFrom.x + 27, y:panFrom.y + 16});
  await until(async () => Math.abs((await svgPoint(500, 350)).x - panFrom.x) > 20, "view actually pans");
  await click(button("Line",ribbon),"keep line active during middle-button navigation");
  const middleOrigin=await svgPoint(500,350);
  await clickPoint(middleOrigin);
  await cdp("Input.dispatchMouseEvent",{type:"mouseMoved",x:middleOrigin.x+65,y:middleOrigin.y+32});
  await until(()=>evaluate(`(()=>{
    const crosshair=document.querySelector('[data-draft-crosshair]');
    const line=document.querySelector('[data-draft-line-preview]');
    if(!crosshair || !line)return false;
    const {e,f}=crosshair.transform.baseVal.getItem(0).matrix;
    return e===line.x2.baseVal.value && f===line.y2.baseVal.value;
  })()`),"CAD crosshair and line preview coincide after zoom and pan");
  await key("Escape",27);
  await until(()=>evaluate("!document.querySelector('[data-draft-line-preview]')"),"Escape clears the line preview");
  await click(button("Line",ribbon),"reactivate line before middle-button navigation");
  await cdp("Input.dispatchMouseEvent",{type:"mousePressed",...middleOrigin,button:"middle",buttons:4,clickCount:1});
  await until(()=>evaluate("getComputedStyle(document.querySelector('[data-model-space]')).cursor==='grabbing'"),"middle pan shows grab cursor while Line is active");
  await cdp("Input.dispatchMouseEvent",{type:"mouseMoved",x:middleOrigin.x+45,y:middleOrigin.y+12,button:"middle",buttons:4});
  await cdp("Input.dispatchMouseEvent",{type:"mouseReleased",x:middleOrigin.x+45,y:middleOrigin.y+12,button:"middle",clickCount:1});
  await until(async()=>Math.abs((await svgPoint(500,350)).x-middleOrigin.x-45)<1,"middle drag pans without drawing");
  const fitPoint=await svgPoint(500,350);
  for(let i=0;i<2;i++){
    await cdp("Input.dispatchMouseEvent",{type:"mousePressed",...fitPoint,button:"middle",buttons:4,clickCount:i+1});
    await cdp("Input.dispatchMouseEvent",{type:"mouseReleased",...fitPoint,button:"middle",clickCount:i+1});
  }
  await until(async()=>Math.abs((await svgPoint(500,350)).x-fitPoint.x)>10,"double middle click fits model");
  assert.equal(await shapeCount("line"),2);
  assert(await evaluate(button("Line",ribbon)+'.getAttribute("aria-pressed")==="true"'));
  await pause(340);
  await click(button("Line", ribbon), "draw with object snaps");
  for (const label of ["Endpoint Snap", "Midpoint Snap"]) {
    const toggle = query(`#viewer-ribbon-tools button[aria-label="${label}"]`);
    if (await evaluate(`${toggle}.getAttribute('aria-pressed')`) !== "true") await click(toggle, "enable " + label);
  }
  await pause(250);
  const snapNear = async (x, y, kind, commit = true) => {
    const exact = await svgPoint(x, y);
    const pt = {x:exact.x + 5, y:exact.y + 3};
    await mouse("mouseMoved", pt);
    await until(() => evaluate(`Boolean(document.querySelector('[data-draft-snap="${kind}"]'))`), kind + " snap marker");
    if (commit) await clickPoint(pt);
  };
  await snapNear(500, 350, "end");
  await snapNear(650, 150, "mid");
  await until(async () => (await shapeCount("line")) === 3, "snapped line is created");
  await saved();
  const withSnap = JSON.parse((await readLocal(precise.document.id)).current).document;
  assert.notEqual(withSnap.entities[2].layerId, "0");
  const [snapStart, snapEnd] = withSnap.entities[2].points;
  assert.deepEqual(snapStart, withSnap.entities[0].points[0]);
  for (const axis of ["x", "y"]) assert(Math.abs(snapEnd[axis] - (withSnap.entities[0].points[0][axis] + withSnap.entities[0].points[1][axis]) / 2) < 1e-12);
  await click(button("Circle", ribbon), "circle for center snap");
  await pause(250);
  await clickPoint(await svgPoint(410, 320));
  await clickPoint(await svgPoint(450, 320));
  await until(() => shapeCount("circle"), "circle on active layer");
  const centerToggle = query('#viewer-ribbon-tools button[aria-label="Center Snap"]');
  if (await evaluate(`${centerToggle}.getAttribute('aria-pressed')`) !== "true") await click(centerToggle, "enable center snap");
  await click(button("Line", ribbon), "test circle center");
  await pause(250);
  const center = await evaluate(`(()=>{const c=${svg}.querySelector('circle');return [c.cx.baseVal.value,c.cy.baseVal.value]})()`);
  await snapNear(...center, "center", false);
  await click(button("Layers", ribbon), "show layers for visibility");
  await click(button("Hide 0", layerPanel), "hide default layer");
  await until(async () => (await shapeCount("line")) === 1, "hidden layer lines disappear");
  await saved();
  const layered = JSON.parse((await readLocal(precise.document.id)).current);
  assert.equal(layered.version, 3);
  assert.equal(layered.document.layers[0].visible, false);
  assert.equal(layered.document.activeLayerId, layered.document.entities[2].layerId);
  await tab("Export");
  await evaluate("window.engineeringDxf=''");
  await click(button("Export Drawing Entities", ribbon), "export layers in a DXF");
  const layeredDxf = await until(() => evaluate("window.engineeringDxf"), "layered DXF");
  assert.match(layeredDxf, /\n2\nLAYER\n70\n2\n/);
  assert.match(layeredDxf, /\n2\n0\n70\n0\n62\n-7\n/);
  assert.match(layeredDxf, /\nLINE\n8\nWalls\n/);
  await reloadHome();
  await click(nameSelector(precise.document.id), "reopen layered drawing");
  await until(async () => (await shapeCount("line")) === 1, "layer stays hidden after reload");
  await click(button("Layers", ribbon), "reopen layers panel");
  await click(button("Show 0", layerPanel), "show default layer after reopening");
  await until(async () => (await shapeCount("line")) === 3, "original geometry restored to view");
  console.log("PASS native point and window selection, endpoint/midpoint/center snaps with pan and zoom, and saved layer visibility");

  await back();
  await click(button("Line", home), "create a transform test drawing");
  await until(() => evaluate(`Boolean(${numericForm})`), "new coordinate form");
  await setUnits("cm");
  await enterLine("-18,-8", "12,12");
  await until(() => shapeCount("line"), "first edit test line");
  await click(button("Layers", ribbon), "open layers for crossing");
  await evaluate(`(el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'Cross');el.dispatchEvent(new Event('input',{bubbles:true}))})(${layerPanel}.querySelector('input'))`);
  await click(button("Add Layer", layerPanel), "add crossing layer");
  await click(`${layerPanel}.querySelector('button[aria-label="Close"]')`, "close crossing layers");
  await enterLine("-12,12", "12,-12");
  await until(async () => (await shapeCount("line")) === 2, "second edit test line");
  await saved();
  await evaluate("window.nativeDownload='';const originalEdit=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/json')blob.text().then(v=>window.nativeDownload=v);return originalEdit(blob)}");
  await click(button("Save Drawing File"), "obtain edit drawing ID");
  const editId = JSON.parse(await until(() => evaluate("window.nativeDownload"), "edit snapshot")).document.id;
  const readEdit = async () => JSON.parse((await readLocal(editId)).current).document;

  const setToggle = async (selector, on) => {
    if ((await evaluate(`${selector}.getAttribute('aria-pressed')`) === "true") !== on) await click(selector, "set drafting toggle");
  };
  const crossingToggle = query('#viewer-ribbon-tools button[aria-label="Intersection Snap"]');
  await setToggle(crossingToggle, true);
  await setToggle(query('#viewer-ribbon-tools button[aria-label="Endpoint Snap"]'), false);
  await setToggle(query('#viewer-ribbon-tools button[aria-label="Midpoint Snap"]'), false);
  await setToggle(query('#viewer-ribbon-tools button[aria-label="Center Snap"]'), false);
  await click(button("Select and Pan", ribbon), "pan crossing drawing");
  const crossOrigin = await svgPoint(476, 326);
  await cdp("Input.dispatchMouseEvent", { type:"mouseWheel", ...crossOrigin, deltaX:0, deltaY:-60 });
  await pause(200);
  const panCross = await svgPoint(476, 326);
  await drag(panCross, { x: panCross.x + 35, y: panCross.y + 20 });
  await until(async () => (await svgPoint(476, 326)).x - panCross.x > 25, "crossing view panned");
  await pause(330);
  await click(button("Line", ribbon), "activate line after panning");
  await pause(250);
  await snapNear(476, 326, "intersection", false);

  await click(button("Layers", ribbon), "show layer controls");
  await click(button("Hide 0", layerPanel), "hide one side of crossing");
  await click(`${layerPanel}.querySelector('button[aria-label="Close"]')`, "close layer controls");
  await pause(200);
  await mouse("mouseMoved", await svgPoint(476, 326));
  assert.equal(await evaluate("Boolean(document.querySelector('[data-draft-snap=intersection]'))"), false);
  await click(button("Layers", ribbon), "restore layer controls");
  await click(button("Show 0", layerPanel), "restore visible crossing");
  await click(`${layerPanel}.querySelector('button[aria-label="Close"]')`, "close restored layers");
  await setToggle(button("Ortho", ribbon), true);
  await pause(250);
  await snapNear(476, 326, "intersection");
  await snapNear(610, 303, "ortho");
  await until(async () => (await shapeCount("line")) === 3, "ortho line generated");
  await saved();
  let editState = await readEdit();
  const worldCm = ({ x, y }) => [(x - 0.5) * 100, (0.5 + y) * 70].map((n) => Math.round(n * 1e6) / 1e6);
  assert.deepEqual(worldCm(editState.entities[2].points[0]), [-2.4, 2.4]);
  assert.ok(Math.abs(editState.entities[2].points[1].y - editState.entities[2].points[0].y) < 1e-12);
  await setToggle(button("Ortho", ribbon), false);

  await click(button("Window selection", ribbon), "window select edit group");
  await pause(200);
  const startWindow = await svgPoint(305, 215), endWindow = await svgPoint(640, 490);
  await drag(startWindow, endWindow);
  await until(async () => (await selected()) === 3, "edit group selected");
  const transform = async (toolbar, title, values) => {
    const dialog = query(`dialog[aria-label="${title}"]`);
    await click(query(`#viewer-ribbon-tools button[aria-label="${title}"]`), toolbar + " command");
    await until(() => evaluate(`Boolean(${dialog}?.open)`), "native transform dialog opened");
    await evaluate(`[...${dialog}.querySelectorAll('input')].forEach((el,i)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(values)}[i]);el.dispatchEvent(new Event('input',{bubbles:true}))})`);
    await click(button("Apply", dialog), "apply " + title);
    await until(() => evaluate(`!${dialog}`), "native transform applied");
    await saved();
    return readEdit();
  };
  const originalLayers = editState.entities.map(({ layerId }) => layerId);
  editState = await transform("Pan", "Move Selection", ["٢،٣"]);
  assert.deepEqual(worldCm(editState.entities[0].points[0]), [-16, -5]);
  editState = await transform("Rotate", "Rotate Selection", ["0,0", "90"]);
  assert.deepEqual(worldCm(editState.entities[0].points[0]), [5, -16]);
  editState = await transform("Scale", "Scale Selection", ["0,0", "2"]);
  assert.deepEqual(worldCm(editState.entities[0].points[0]), [10, -32]);
  editState = await transform("Mirror", "Mirror Selection", ["0,0", "@1,0"]);
  assert.deepEqual(worldCm(editState.entities[0].points[0]), [10, 32]);
  editState = await transform("Copy", "Copy Selection", ["1,0"]);
  assert.equal(editState.entities.length, 6);
  assert.deepEqual(worldCm(editState.entities[3].points[0]), [11, 32]);
  assert.deepEqual(editState.entities.map(({ layerId }) => layerId), [...originalLayers, ...originalLayers]);
  await click(query('#viewer-ribbon-tools button[aria-label="Erase Selection"]'), "erase the original selection as one operation");
  await saved();
  assert.deepEqual((await readEdit()).entities, editState.entities.slice(3));
  await click(button("Undo Drawing Edit", ribbon), "undo group erase");
  await saved();
  assert.deepEqual((await readEdit()).entities, editState.entities);
  await click(button("Redo Drawing Edit", ribbon), "redo group erase");
  await saved();
  assert.deepEqual((await readEdit()).entities, editState.entities.slice(3));
  console.log("PASS exact native group editing with six commands, stable layers, undo/redo, visible intersections, and Ortho after panning and zooming");

  await back();
  await click(button("Circle", home), "create numeric shapes test drawing");
  const shapeForm = (name) => query(`form[aria-label="Draw ${name} by Coordinates"]`);
  const enterShape = async (name, values, closed = false) => {
    const form = shapeForm(name);
    await until(() => evaluate(`Boolean(${form})`), "numeric " + name + " controls");
    await evaluate(`[...${form}.querySelectorAll('input:not([type=checkbox]),textarea')].forEach((el,i)=>{const prototype=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(el,${JSON.stringify(values)}[i]);el.dispatchEvent(new Event('input',{bubbles:true}))})`);
    if (closed) await click(`${form}.querySelector('[type=checkbox]')`, "close numeric polyline");
    await click(button("Create Numeric Shape", form), "submit " + name);
  };
  await until(() => evaluate(`Boolean(${shapeForm("Circle")})`), "circle coordinate form");
  await setUnits("cm");
  await enterShape("Circle", ["٠،٠", "٠"]);
  await until(() => evaluate(`Boolean(${shapeForm("Circle")}.querySelector('[role=alert]'))`), "reject zero radius");
  await enterShape("Circle", ["٠،٠", "٢"]);
  await until(() => shapeCount("circle"), "create exact circle");
  await saved();
  await evaluate("window.circleComparisonFile='';const circleArchive=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(value=>window.circleComparisonFile=value);return circleArchive(blob)}");
  await click(button("Save Drawing File"), "save circle comparison fixture");
  const circleReference = JSON.parse(await until(() => evaluate("window.circleComparisonFile"), "circle comparison archive"));
  const circleCenter = circleReference.document.entities[0].points[0];
  circleReference.document.entities.push({ ...circleReference.document.entities[0], type: "arc", id: "removed-arc",
    points: [circleCenter, { x: circleCenter.x + .1, y: circleCenter.y }, { x: circleCenter.x, y: circleCenter.y + .1 }] });
  circleReference.document.entities.push({ ...circleReference.document.entities[0], type: "rect", id: "removed-box",
    points: [circleCenter, { x: circleCenter.x + .1, y: circleCenter.y + .1 }] });
  const triangle = [circleCenter, {x:circleCenter.x+.03,y:circleCenter.y}, {x:circleCenter.x+.03,y:circleCenter.y+.04/0.7}];
  for (const closed of [true,false]) circleReference.document.entities.push({
    ...circleReference.document.entities[0], type:"polyline", id:"path-"+closed, points:closed ? [...triangle,circleCenter] : triangle
  });
  circleReference.document.entities[0].points = [
    { x: circleCenter.x - 3 / 1000, y: circleCenter.y - 4 / 700 },
    { x: circleCenter.x + 22 / 1000, y: circleCenter.y - 4 / 700 },
  ];
  await click(button("Compare Drawing", ribbon), "open circle comparison");
  await until(() => evaluate(`Boolean(${comparisonDialog}?.open)`), "circle comparison dialog");
  await evaluate(`(()=>{
    const input=${comparisonDialog}.querySelector('input[type=file]');
    const data=new DataTransfer();
    data.items.add(new File([${JSON.stringify(JSON.stringify(circleReference))}],"circle-reference.cadstudio"));
    input.files=data.files;
    input.dispatchEvent(new Event("change",{bubbles:true}));
    const tolerance=${comparisonDialog}.querySelector('[inputmode=decimal]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(tolerance,"0.25");
    tolerance.dispatchEvent(new Event("input",{bubbles:true}));
  })()`);
  await click(button("Compare revisions", comparisonDialog), "compare circle revisions");
  await until(() => evaluate(`["Removed polyline","Open polyline","Closed polyline","Path length 120 mm","Path length 70 mm"].every(label=>${comparisonDialog}.textContent.includes(label))`), "polyline closure and lengths");
  await until(() => evaluate(`["Removed arc","Counterclockwise sweep 90°"].every(label=>${comparisonDialog}.textContent.includes(label))`), "quarter arc evidence");
  await until(() => evaluate(`["Removed rectangle","Modified circle","Center displacement 5 mm","Radius change -5 mm"].every(label=>${comparisonDialog}.textContent.includes(label))`), "rectangle removal, circle displacement and signed radius displayed");
  await key("Escape", 27);
  await until(() => evaluate(`!${comparisonDialog}`), "close circle comparison");
  console.log("PASS circle comparison displays 5 mm center displacement and -5 mm radius change");
  for (const [name, geometry, values, closed] of [
    ["Rectangle", "rect", ["-12,-2", "@4,3"]],
    ["Polyline", "polyline", ["-10,8\n@6,0\n@0,4"], true],
    ["Arc", "path", ["4,6", "3", "270,120"]],
    ["Ellipse", "ellipse", ["15,-8", "@4,0", "2"]],
  ]) {
    await click(button(name, ribbon), name + " numeric tool");
    await enterShape(name, values, closed);
    await until(() => shapeCount(geometry), "create exact " + name);
  }
  await saved();
  await evaluate("window.nativeShapes='';window.shapesDxf='';const originalShapes=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/json')blob.text().then(v=>window.nativeShapes=v);if(blob.type==='application/dxf')blob.text().then(v=>window.shapesDxf=v);return originalShapes(blob)}");
  await click(button("Save Drawing File"), "download shapes snapshot");
  const shapeDoc = JSON.parse(await until(() => evaluate("window.nativeShapes"), "shape file downloaded"));
  assert.equal(shapeDoc.version, 4);
  await click(button("Select and Pan", ribbon), "select oriented ellipse");
  await pause(280);
  await clickPoint(await svgPoint(690, 430));
  await until(() => evaluate(`Boolean(${svg}.querySelector('ellipse[stroke="#f59e0b"]'))`), "select ellipse stroke");
  const editEllipse = async (title, values) => {
    const dialog = query(`dialog[aria-label="${title}"]`);
    await click(query(`#viewer-ribbon-tools button[aria-label="${title}"]`), title);
    await until(() => evaluate(`Boolean(${dialog}?.open)`), "ellipse transform dialog");
    await evaluate(`[...${dialog}.querySelectorAll('input')].forEach((el,i)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(values)}[i]);el.dispatchEvent(new Event('input',{bubbles:true}))})`);
    await click(button("Apply", dialog), "apply " + title);
    await until(() => evaluate(`!${dialog}`), "applied ellipse transform");
    await saved();
  };
  await editEllipse("Rotate Selection", ["15,-8", "30"]);
  await editEllipse("Mirror Selection", ["15,-8", "@1,1"]);
  const shapesSaved = JSON.parse((await readLocal(shapeDoc.document.id)).current);
  assert.deepEqual(worldCm(shapesSaved.document.entities[4].points[1]), [17, -4.535898]);
  await tab("Export");
  await click(button("Export Drawing Entities", ribbon), "export numeric shapes");
  const shapesDxf = await until(() => evaluate("window.shapesDxf"), "download shapes DXF");
  assert.deepEqual([...shapesDxf.matchAll(/\n0\n(CIRCLE|LWPOLYLINE|ARC|ELLIPSE)\n/g)].map((m) => m[1]), ["CIRCLE", "LWPOLYLINE", "LWPOLYLINE", "ARC", "ELLIPSE"]);
  await reloadHome();
  await click(nameSelector(shapeDoc.document.id), "reopen v4 oriented ellipse");
  await until(() => shapeCount("ellipse"), "reload visible oriented ellipse");
  assert.deepEqual(JSON.parse((await readLocal(shapeDoc.document.id)).current).document.entities, shapesSaved.document.entities);
  await back();
  await upload("numeric-shapes-roundtrip.dxf", shapesDxf, "application/dxf");
  await until(() => evaluate("document.querySelector('[data-dxf-import-report] summary')?.textContent.includes('5 entities')"), "production reader accepts all five generated DXF entities");
  console.log("PASS numeric creation, v4 ellipse rotation and reflection, reopening and five-entity DXF export/import");

  await back();
  await click(button("Line", home), "start precision trim drawing");
  await until(() => evaluate(`Boolean(${numericForm})`), "open numeric line form for precision edits");
  await setUnits("cm");
  await enterLine("0,-12", "0,12");
  await enterLine("-15,0", "15,0");
  await enterLine("8,5", "16,5");
  await until(async () => (await shapeCount("line")) === 3, "three fixture lines");
  await saved();
  await evaluate("window.precisionDownload='';const originalPrecision=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/json')blob.text().then(v=>window.precisionDownload=v);return originalPrecision(blob)}");
  await click(button("Save Drawing File"), "obtain precision document ID");
  const precisionId = JSON.parse(await until(() => evaluate("window.precisionDownload"), "download precision drawing")).document.id;
  const readPrecision = async () => JSON.parse((await readLocal(precisionId)).current).document.entities;
  const beforePrecision = await readPrecision();
  await click(button("Trim Line", ribbon), "trim command");
  await pause(240);
  await clickPoint(await svgPoint(500, 260));
  await until(() => evaluate("document.body.innerText.includes('Click the part of the line to trim.')"), "visible boundary chosen");
  await clickPoint(await svgPoint(600, 350));
  await saved();
  assert.deepEqual(worldCm((await readPrecision())[1].points[1]), [0, 0]);
  await click(button("Extend Line", ribbon), "extend command uses selected boundary");
  await pause(240);
  await clickPoint(await svgPoint(640, 300));
  await until(() => evaluate("document.body.innerText.includes('Select another line that meets the actual boundary')"), "wrong endpoint rejected");
  await clickPoint(await svgPoint(585, 300));
  await saved();
  assert.deepEqual(worldCm((await readPrecision())[2].points[0]), [0, 5]);
  await click(button("Select and Pan", ribbon), "select line to offset");
  await pause(240);
  await clickPoint(await svgPoint(425, 350));
  await click(button("Offset", ribbon), "open precise offset dialog");
  const offsetForm = query('form[role=dialog][aria-label="Offset"]');
  await until(() => evaluate(`Boolean(${offsetForm})`), "offset form visible");
  await click(button("Apply", offsetForm), "reject default zero offset");
  await until(() => evaluate(`Boolean(${offsetForm}.querySelector('[role=alert]'))`), "invalid offset feedback");
  await evaluate(`(el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'٢');el.dispatchEvent(new Event('input',{bubbles:true}))})(${offsetForm}.querySelector('input'))`);
  await click(button("Apply", offsetForm), "offset by two centimeters");
  await saved();
  const precisionResult = await readPrecision();
  assert.equal(precisionResult.length, 4);
  assert.deepEqual(precisionResult[3].points.map(worldCm), [[-15, 2], [0, 2]]);
  for (let i = 0; i < 3; i++) {
    await click(button("Undo Drawing Edit", ribbon), "undo one precision operation");
    await saved();
  }
  assert.deepEqual(await readPrecision(), beforePrecision);
  for (let i = 0; i < 3; i++) {
    await click(button("Redo Drawing Edit", ribbon), "redo one precision operation");
    await saved();
  }
  assert.deepEqual(await readPrecision(), precisionResult);
  await reloadHome();
  await click(nameSelector(precisionId), "reopen precision edits");
  await until(async () => (await shapeCount("line")) === 4, "precision geometry reopens");
  console.log("PASS finite boundary trim and extend, exact signed offset, rejection, group history and reopening");

  const connectionPanel = (mode) => query(`[data-connection-tool="${mode}"]`);
  const chooseCorner = async (toolbar, mode, size) => {
    await click(button(toolbar, ribbon), "open " + toolbar);
    const panel = connectionPanel(mode);
    await evaluate(`(el=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(size)});el.dispatchEvent(new Event('input',{bubbles:true}))})(${panel}.querySelector('input'))`);
    await pause(220);
    await clickPoint(await svgPoint(425, 350));
    await until(() => evaluate(`${panel}.textContent.includes('second line to keep')`), "corner's first side selected");
    await clickPoint(await svgPoint(500, 260));
  };
  await chooseCorner("Fillet", "fillet", "٢");
  await until(() => shapeCount("path"), "fillet adds arc");
  await saved();
  const filleted = await readPrecision();
  const filletArc = filleted.find(({ type }) => type === "arc");
  assert.deepEqual(worldCm(filletArc.points[0]), [-2, 2]);
  assert.deepEqual(new Set(filletArc.points.slice(1).map(p => worldCm(p).join(","))), new Set(["-2,0", "0,2"]));
  await click(button("Undo Drawing Edit", ribbon), "undo fillet atomically");
  await saved();
  assert.deepEqual(await readPrecision(), precisionResult);
  await click(button("Redo Drawing Edit", ribbon), "redo fillet atomically");
  await saved();
  assert.deepEqual(await readPrecision(), filleted);
  await click(button("Undo Drawing Edit", ribbon), "restore corner before chamfer");
  await saved();
  await chooseCorner("Chamfer", "chamfer", "100");
  await until(() => evaluate(`Boolean(${connectionPanel("chamfer")}.querySelector('[role=alert]'))`), "oversize chamfer rejected");
  assert.deepEqual(await readPrecision(), precisionResult);
  await chooseCorner("Chamfer", "chamfer", "٣");
  await until(async () => (await shapeCount("line")) === 5, "chamfer adds straight segment");
  await saved();
  const chamferLine = (await readPrecision()).find(({ id }) => !precisionResult.some((entity) => entity.id === id));
  assert.deepEqual(chamferLine.points.map(worldCm), [[-3, 0], [0, 3]]);
  await click(button("Undo Drawing Edit", ribbon), "undo chamfer atomically");
  await saved();
  const midpointMode = query('#viewer-ribbon-tools button[aria-label="Midpoint Snap"]');
  if ((await evaluate(`${midpointMode}.getAttribute('aria-pressed')`)) !== "true") await click(midpointMode, "turn on midpoint snap");
  await click(button("Break Line", ribbon), "split a line at the midpoint");
  await pause(220);
  await clickPoint(await svgPoint(425, 350));
  await until(async () => (await shapeCount("line")) === 5, "break creates two contiguous lines");
  await saved();
  const split = await readPrecision();
  assert.deepEqual(worldCm(split[1].points[1]), [-7.5, 0]);
  assert.deepEqual(split[1].points[1], split[2].points[0]);
  await click(button("Join Lines", ribbon), "join the two halves");
  await pause(220);
  await clickPoint(await svgPoint(385, 350));
  await clickPoint(await svgPoint(465, 350));
  await until(() => shapeCount("polyline"), "join creates a continuous polyline");
  await saved();
  const joined = await readPrecision();
  assert.deepEqual(joined[1].points.map(worldCm), [[-15, 0], [-7.5, 0], [0, 0]]);
  await click(button("Undo Drawing Edit", ribbon), "undo join atomically");
  await saved();
  assert.deepEqual(await readPrecision(), split);
  await click(button("Redo Drawing Edit", ribbon), "redo join atomically");
  await saved();
  await reloadHome();
  await click(nameSelector(precisionId), "reopen joined line");
  await until(() => shapeCount("polyline"), "joined geometry is restored");
  assert.deepEqual(await readPrecision(), joined);
  console.log("PASS Fillet, Chamfer, snapped Break, Join and atomic undo/redo across reopening");

  await back();
  await click(button("Line", home), "grip drawing");
  await until(() => evaluate(`Boolean(${numericForm})`), "grip drawing ready");
  await setUnits("cm");
  await enterLine("-8,0", "8,0");
  await click(button("Circle", ribbon), "quadrant fixture");
  await enterShape("Circle", ["0,0", "4"]);
  await saved();
  for (const kind of ["Endpoint", "Midpoint", "Center", "Intersection", "Quadrant"]) {
    await setToggle(query(`#viewer-ribbon-tools button[aria-label="${kind} Snap"]`), kind === "Quadrant");
  }
  await click(button("Select and Pan", ribbon), "pick grip owner");
  await pause(250);
  await clickPoint(await svgPoint(560,350));
  const grip = query('[data-grip="1"]');
  await until(() => evaluate(`Boolean(${grip})`), "endpoint grip visible");
  await click(button("Rotate View", ribbon), "rotate view");
  await pause(250);
  const span = async () => Math.abs((await svgPoint(580,350)).y - (await svgPoint(420,350)).y);
  const rotated = await span();
  assert.ok(rotated > 10);
  await cdp("Input.dispatchMouseEvent", {type:"mouseWheel", ...await svgPoint(500,350), deltaX:0, deltaY:-90});
  await pause(300);
  assert.ok(await span() > rotated);
  const gripPosition = await evaluate(`(()=>{const r=${grip}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
  const expected = await svgPoint(580,350);
  assert.ok(Math.hypot(gripPosition.x-expected.x,gripPosition.y-expected.y)<2, JSON.stringify({gripPosition,expected}));
  await click(grip, "activate endpoint");
  await snapNear(500,310,"quadrant");
  await saved();
  await evaluate("window.gripDownload='';const originalGrip=URL.createObjectURL.bind(URL);URL.createObjectURL=(blob)=>{if(blob.type==='application/json')blob.text().then(v=>window.gripDownload=v);return originalGrip(blob)}");
  await click(button("Save Drawing File"), "save grip drawing");
  const gripId = JSON.parse(await until(() => evaluate("window.gripDownload"), "grip download")).document.id;
  const readGrip = async () => JSON.parse((await readLocal(gripId)).current).document.entities;
  assert.deepEqual(worldCm((await readGrip())[0].points[1]), [0,4]);
  await click(button("Undo Drawing Edit", ribbon), "undo grip");
  await saved();
  assert.deepEqual(worldCm((await readGrip())[0].points[1]), [8,0]);
  await click(button("Redo Drawing Edit", ribbon), "redo grip");
  await saved();
  assert.deepEqual(worldCm((await readGrip())[0].points[1]), [0,4]);
  await click(button("Line", ribbon), "polar line");
  await setToggle(button("Polar Tracking"),true);
  await pause(250);
  await clickPoint(await svgPoint(400,450));
  const nearPolar = await svgPoint(470,381);
  await mouse("mouseMoved",nearPolar);
  await until(() => evaluate("Boolean(document.querySelector('[data-draft-snap=polar]'))"), "polar marker");
  await clickPoint(nearPolar);
  await saved();
  const gripResult = await readGrip();
  const [fromPolar,toPolar] = gripResult[2].points.map(worldCm);
  assert.ok(Math.abs(toPolar[0]-fromPolar[0] - (toPolar[1]-fromPolar[1])) < 0.000003 && toPolar[0]>fromPolar[0]);
  await reloadHome();
  await click(nameSelector(gripId), "reopen grip drawing");
  await until(async () => (await shapeCount("line")) === 2, "two saved lines");
  assert.deepEqual(await readGrip(),gripResult);
  console.log("PASS rotated zoomed grips, quadrant, polar tracking, undo, redo and reopening");
  const openCommands = async (text) => {
    await click(button("Command line", ribbon), "open command palette");
    await until(() => evaluate("document.activeElement.matches('input[aria-label=\"Command line\"]')"), "command input focused");
    const aliases = await evaluate("[...document.querySelectorAll('[data-cad-command] kbd')].map(k=>k.textContent)");
    assert.equal(new Set(aliases).size,30);
    await cdp("Input.insertText",{text});
  };
  await openCommands("tR");
  await until(() => evaluate("document.querySelectorAll('[data-cad-command]').length===1"), "filtered trim");
  await key("Escape",27);
  assert.equal(await evaluate(button("Trim Line",ribbon)+".getAttribute('aria-pressed')"),"false");
  await openCommands("O");
  await key("Enter",13);
  await until(() => evaluate(button("Offset",ribbon)+".getAttribute('aria-pressed')==='true'"), "offset pending");
  await key("Escape",27);
  await until(() => evaluate(button("Offset",ribbon)+".getAttribute('aria-pressed')==='false'"), "offset canceled");
  for (const [input,label] of [["tR","Trim Line"],["EX","Extend Line"],["F","Fillet"],["CHA","Chamfer"],["BR","Break Line"],["J","Join Lines"],["قص خط","Trim Line"],["L","Line"]]) {
    await openCommands(input);
    await key("Enter",13);
    await until(() => evaluate(button(label,ribbon)+".getAttribute('aria-pressed')==='true'"), "command activates " + label);
    await key("Escape",27);
  }
  await openCommands("L");
  await click(query('[data-cad-command="line"]'), "pick line suggestion");
  await until(() => evaluate(`Boolean(${numericForm})`),"coordinates after suggestion");
  await evaluate(`${numericForm}.querySelector('input').focus()`);
  await cdp("Input.insertText",{text:"TR"});
  assert.equal(await evaluate("document.activeElement.value.includes('TR')"),true);
  assert.equal(await evaluate(button("Trim Line",ribbon)+".getAttribute('aria-pressed')"),"false");
  assert.deepEqual(await readGrip(),gripResult);
  console.log("PASS 30 distinct aliases, English and Arabic commands, cancellation, suggestions and field isolation");

  await back();
  await evaluate("window.arabicCanvasCalls=[];window.originalCadFillText=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(text,...args){if(text.includes('CAD-42')) window.arabicCanvasCalls.push({text,direction:this.direction,anchor:this.textAlign});return window.originalCadFillText.call(this,text,...args)};");
  await upload("arabic-plot-fixture.dxf", fs.readFileSync(path.join(root, ".wrangler/arabic-plot-fixture.dxf"), "utf8"), "application/dxf");
  await until(() => evaluate("window.arabicCanvasCalls.length>=2"), "production DXF Canvas draws both Arabic labels");
  const canvas = await evaluate("window.arabicCanvasCalls.slice(0,2)");
  assert.match(canvas[0].text, /^مِقْطَعٌ/);
  assert.equal(canvas[0].direction, "rtl");
  assert.equal(canvas[0].anchor, "right");
  assert.match(canvas[1].text, /^CAD-42/);
  assert.equal(canvas[1].direction, "ltr");
  assert.equal(canvas[1].anchor, "left");
  const beforeZoom = await evaluate("window.arabicCanvasCalls.length");
  await evaluate("(()=>{const el=document.querySelector('[aria-label=\"Drawing Canvas\"]');const r=el.getBoundingClientRect();el.dispatchEvent(new WheelEvent('wheel',{deltaY:168,clientX:r.x+r.width/2,clientY:r.y+r.height/2,bubbles:true,cancelable:true}));})()");
  await until(() => evaluate("window.arabicCanvasCalls.length>" + beforeZoom), "show all mixed labels together");
  const textScreenshot = await cdp("Page.captureScreenshot", {format:"png"});
  fs.writeFileSync(path.join(root, ".wrangler", "arabic-dxf-canvas.png"), Buffer.from(textScreenshot.data,"base64"));
  await evaluate("CanvasRenderingContext2D.prototype.fillText=window.originalCadFillText");
  console.log("PASS production Canvas paints RTL and LTR mixed DXF labels with independent physical anchors");

  const searchPrinted = (file) => evaluate(`(async()=>{
    const lib=await import('/proof/pdf.mjs');
    lib.GlobalWorkerOptions.workerSrc='/proof/pdf.worker.mjs';
    const old=globalThis.pdfjsLib;
    globalThis.pdfjsLib=lib;
    const {EventBus,PDFFindController,FindState}=await import('/proof/pdf_viewer.mjs');
    const loading=lib.getDocument({url:${file==="direct" ? "window.directUrl" : "new URL('/proof/"+file+".pdf',location.href).href"}});
    const pdf=await loading.promise;
    const page=await pdf.getPage(1);
    const content=await page.getTextContent();
    const text=content.items.map(x=>x.str);
    let selection="";
    if (${file==="direct"}) {
      const container=document.createElement("div");
      container.style.cssText="position:absolute;left:-5000px;white-space:pre";
      document.body.append(container);
      try {
        const layer=new lib.TextLayer({textContentSource:content,container,viewport:page.getViewport({scale:1})});
        await layer.render();
        const range=document.createRange();
        range.selectNodeContents(container);
        const sel=window.getSelection();
        sel.removeAllRanges();sel.addRange(range);
        selection=sel.toString();sel.removeAllRanges();
      } finally {container.remove();}
    }
    const query=async (text,matchDiacritics=false)=>new Promise((resolve,reject)=>{
      const bus=new EventBus();
      const finder=new PDFFindController({eventBus:bus,linkService:{page:1,pagesCount:1}});
      finder.setDocument(pdf);
      const timer=setTimeout(()=>reject(Error('Search did not settle: '+text)),5000);
      bus.on('updatefindcontrolstate', event=>{
        if (event.state===FindState.PENDING) return;
        clearTimeout(timer);
        resolve(event.state === FindState.FOUND);
      });
      bus.dispatch('find',{query:text,phraseSearch:true,caseSensitive:false,matchDiacritics});
    });
    try {return {text,selection,arabic:await query('مقطع عربي'),marked:await query('مِقْطَعٌ عَرَبِيّ',true),latin:await query('CAD-42'),unit:await query('100 mm')};}
    finally {await loading.destroy();globalThis.pdfjsLib=old;}
  })()`);
  const pdfSearch = await searchPrinted("arabic");
  console.log("PDF.js search:", JSON.stringify({arabic:pdfSearch.arabic,latin:pdfSearch.latin,unit:pdfSearch.unit}));
  assert(pdfSearch.text.some((entry)=>typeof entry==="string"&&/[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]/u.test(entry)));
  assert.equal(pdfSearch.latin, true);
  assert.equal(pdfSearch.unit, true);
  assert.deepEqual(errors, []);
  console.log("PASS Latin identifier and reference dimension are searchable; Arabic phrase search was characterized separately");

  const printPdf = async (output, expected) => {
    await tab("Export");
    await evaluate(`(()=>{
      const original=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){
        if(!this.download.endsWith('.pdf'))return original.call(this);
        HTMLAnchorElement.prototype.click=original;
        fetch(this.href).then(r=>r.blob()).then(blob=>{
          window.directUrl=URL.createObjectURL(blob);
          const reader=new FileReader();
          reader.onload=()=>window.directFile=reader.result.split(',')[1];
          reader.readAsDataURL(blob);
        });
      };
    })()`);
    await click(button("Export Searchable PDF",ribbon),"direct PDF command");
    await click(query("[data-plot-submit]:enabled"),"confirm PDF preview");
    await until(()=>evaluate("Boolean(window.directFile)"),"direct download");
    fs.writeFileSync(path.join(scratch,"direct-"+output),Buffer.from(await evaluate("window.directFile"),"base64"));
    const result=await searchPrinted("direct");
    console.log("Direct PDF",output,JSON.stringify(result));
    if (!output.includes("hatch") && !output.includes("dimensions")) assert(result.arabic && result.marked && result.latin);
    const copied=result.text.join("");
    assert.equal(result.selection.replace(/[\r\n]/g,""),copied);
    if (output.includes("hatch")) {
      assert.equal(copied,"");
    } else if (output.includes("angular")) {
      assert(copied.includes("45.00°") && copied.includes("90.00°"));
    } else if (output.includes("radial")) {
      assert(copied.includes("R5.00 cm") && copied.includes("Ø12.0 cm"));
    } else if (output.includes("dimensions")) {
      assert(copied.includes("30.00 cm") && copied.includes("50.0 cm"));
    } else if (output.includes("native")) {
      assert(result.selection.includes("مِقْطَعٌ عَرَبِيّ (CAD-57) ١٢"));
      assert(copied.includes(paragraphText.replace(/\n/g,"")));
      assert(result.selection.includes("مِقْطَعٌ عَرَبِيّ (CAD-42)"));
      assert(result.selection.includes("Level 02 مدخل"));
      assert(copied.includes("EDGE-91"));
    }
    else {
      assert(result.unit);
      assert(result.selection.includes("مِقْطَعٌ عَرَبِيّ (CAD-42) — المقياس 1:50"));
      assert(result.selection.includes("CAD-42 (مِقْطَعٌ عَرَبِيّ) 2026"));
    }
    await evaluate("URL.revokeObjectURL(window.directUrl)");
    await click(button("Print / save PDF", ribbon), "actual application print command");
    await click(query("[data-plot-submit]:enabled"),"confirm browser print");
    const frame = "document.querySelector('iframe[data-cad-print]')";
    await until(() => evaluate("Boolean(" + frame + "?.contentDocument?.querySelector('main>img')?.naturalWidth)"), "print frame image ready");
    const overlay = await evaluate("[..." + frame + ".contentDocument.querySelectorAll('main svg text')].map(node=>({text:node.textContent,direction:node.getAttribute('direction'),anchor:node.getAttribute('text-anchor')}))");
    if (output.includes("native")) {
      const inside=await evaluate(`(()=>{
        const sheet=${frame}.contentDocument.querySelector('main'),r=sheet.getBoundingClientRect();
        return [...sheet.querySelectorAll('svg text')].every(n=>{
          const b=n.getBoundingClientRect();
          return b.left>=r.left-1 && b.right<=r.right+1 && b.top>=r.top-1 && b.bottom<=r.bottom+1;
        });
      })()`);
      assert(inside,"all rotated and legacy labels inside paper");
    }
    for (const label of expected) {
      assert(overlay.some((row) => row.text.includes(label.text) && row.direction === label.direction && row.anchor === label.anchor), JSON.stringify(overlay));
    }
    const html = await evaluate(`(async()=>{
      const doc=${frame}.contentDocument;
      const img=doc.querySelector('main>img');
      const blob=await fetch(img.src).then(r=>r.blob());
      const data=await new Promise(resolve=>{const read=new FileReader();read.onload=()=>resolve(read.result);read.readAsDataURL(blob);});
      const copied=doc.documentElement.cloneNode(true);
      copied.querySelector('main>img').src=data;
      return '<!doctype html>'+copied.outerHTML;
    })()`);
    const {frameTree} = await cdp("Page.getFrameTree");
    await cdp("Page.setDocumentContent", {frameId:frameTree.frame.id,html});
    await until(() => evaluate("Boolean(document.querySelector('main>img')?.naturalWidth)"), "promoted print document is ready");
    const pdf = await cdp("Page.printToPDF", {preferCSSPageSize:true,displayHeaderFooter:false,printBackground:true});
    fs.writeFileSync(path.join(root, ".wrangler", output), Buffer.from(pdf.data,"base64"));
  };
  await printPdf("cad-app-arabic-dxf.pdf", [
    { text:"مِقْطَعٌ", direction:"rtl", anchor:"start" },
    { text:"CAD-42 (", direction:"ltr", anchor:"start" },
    { text:"مَسَافَةُ", direction:"rtl", anchor:"start" },
  ]);
  console.log("PASS actual DXF print command produces a PDF with RTL Arabic and LTR mixed labels");
  await cdp("Page.navigate",{url});
  await until(()=>evaluate("Boolean("+home+")"),"dimension home");
  await click(button("Line",home),"new linked dimensions");
  await until(()=>evaluate(`Boolean(${numericForm})`),"dimension line input");
  await setUnits("cm");
  await enterLine("-15,-20","15,20");
  await enterLine("5,20","5,25");
  await saved();
  await setToggle(query('#viewer-ribbon-tools button[aria-label="Endpoint Snap"]'),true);
  const dims="[...document.querySelectorAll('[data-draft-geometry] [data-dimension]')]";
  for (const command of ["DLI","DAL"]) {
    await openCommands(command);
    await key("Enter",13);
    await until(()=>evaluate("Boolean(document.querySelector('[data-dimension-controls]'))"),command);
    if(command==="DAL") await evaluate(`for(const [key,value] of [["precision","1"],["style","ticks"]]){const field=document.querySelector("[data-dim-"+key+"]");field.value=value;field.dispatchEvent(new Event("change",{bubbles:true}))}`);
    await pause(350);
    await snapNear(350,550,"end");
    await snapNear(650,150,"end");
    const location=await svgPoint(...(command==="DLI"?[500,610]:[360,260]));
    await mouse("mouseMoved",location);
    await until(()=>evaluate("Boolean(document.querySelector('svg:not([data-draft-geometry]) [data-dimension]'))"),"dimension preview");
    await clickPoint(location);
    await saved();
  }
  const labels=()=>evaluate(dims+".map(n=>n.textContent)");
  assert.deepEqual(await labels(),["30.00 cm","50.0 cm"]);
  assert(await evaluate(dims+".every(n=>n.dataset.linked==='2')"));
  await evaluate("window.dimensionFile='';const origDim=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(v=>window.dimensionFile=v);return origDim(blob)}");
  await click(button("Save Drawing File"),"save dimensions");
  const dimFile=JSON.parse(await until(()=>evaluate("window.dimensionFile"),"dimension archive"));
  assert.equal(dimFile.version,7);
  assert.equal(dimFile.document.entities.at(-1).dimension.style,"ticks");
  await reloadHome();
  await click(nameSelector(dimFile.document.id),"reopen linked dimensions");
  await until(()=>evaluate(dims+".length===2"),"reopened dimensions");
  assert.deepEqual(await labels(),["30.00 cm","50.0 cm"]);
  await pause(350);
  await clickPoint(await svgPoint(500,350));
  await click(query('[data-grip="1"]'),"change measured length");
  await snapNear(550,150,"end");
  await saved();
  assert.deepEqual(await labels(),["20.00 cm","44.7 cm"]);
  await click(button("Undo Drawing Edit",ribbon),"undo length change");
  await saved();
  await clickPoint(await svgPoint(500,350));
  await key("Delete",46);
  await until(()=>evaluate(dims+".filter(n=>n.dataset.missing==='true').length===2"),"warn about deleted reference");
  await click(button("Undo Drawing Edit",ribbon),"restore measured source");
  await saved();
  assert.deepEqual(await labels(),["30.00 cm","50.0 cm"]);
  await printPdf("cad-dimensions.pdf",["30.00 cm","50.0 cm"].map(text=>({text,direction:"ltr",anchor:"middle"})));
  console.log("PASS linked dimensions, length update, v7, missing references, undo and PDF");
  await cdp("Page.navigate", {url});
  await until(()=>evaluate("Boolean("+home+")"),"dimension home");
  await click(button("Circle",home),"radial drawing");
  await until(()=>evaluate("Boolean("+shapeForm("Circle")+")"),"circle form");
  await setUnits("cm");
  await enterShape("Circle",["-20,0","5"]);
  await until(()=>shapeCount("circle"),"measured circle");
  await click(button("Arc",ribbon),"measured arc");
  await enterShape("Arc",["20,0","6","0,90"]);
  await saved();
  for (const command of ["DRA","DDI"]) {
    await openCommands(command);
    await key("Enter",13);
    await until(()=>evaluate("Boolean(document.querySelector('[data-dimension-controls]'))"),command);
    if(command==="DDI") await evaluate(`for(const [key,value] of [["precision","1"],["style","ticks"]]){const field=document.querySelector("[data-dim-"+key+"]");field.value=value;field.dispatchEvent(new Event("change",{bubbles:true}))}`);
    await pause(350);
    await clickPoint(await svgPoint(...(command==="DRA"?[250,350]:[742.426,307.574])));
    const location=await svgPoint(...(command==="DRA"?[170,240]:[820,220]));
    await mouse("mouseMoved",location);
    await until(()=>evaluate("Boolean(document.querySelector('svg:not([data-draft-geometry]) [data-dimension]'))"),"dimension preview");
    await clickPoint(location);
    await saved();
  }

  assert.deepEqual(await labels(),["R5.00 cm","Ø12.0 cm"]);
  assert(await evaluate(dims+".every(n=>n.dataset.linked==='1')"));
  await evaluate("window.dimensionFile='';const origDim=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(v=>window.dimensionFile=v);return origDim(blob)}");
  await click(button("Save Drawing File"),"save dimensions");
  const radialFile=JSON.parse(await until(()=>evaluate("window.dimensionFile"),"dimension archive"));
  assert.equal(radialFile.version,8);
  assert.equal(radialFile.document.entities.at(-1).radial.style,"ticks");
  await reloadHome();
  await click(nameSelector(radialFile.document.id),"reopen linked dimensions");
  await until(()=>evaluate(dims+".length===2"),"reopened dimensions");
  assert.deepEqual(await labels(),["R5.00 cm","Ø12.0 cm"]);
  await pause(350);
  await clickPoint(await svgPoint(300,400));
  await key("Delete",46);
  await until(()=>evaluate(dims+".filter(n=>n.dataset.missing==='true').length===1"),"warn about deleted reference");
  await click(button("Undo Drawing Edit",ribbon),"restore measured source");
  await saved();
  assert.deepEqual(await labels(),["R5.00 cm","Ø12.0 cm"]);
  await printPdf("cad-radial-dimensions.pdf",[{text:"R5.00 cm",direction:"ltr",anchor:"end"},{text:"Ø12.0 cm",direction:"ltr",anchor:"start"}]);
  console.log("PASS radial dimensions v8 and PDF");
  await cdp("Page.navigate",{url});
  await until(()=>evaluate("Boolean("+home+")"),"angular home");
  await click(button("Line",home),"angular drawing");
  await until(()=>evaluate("Boolean("+numericForm+")"),"line form");
  await setUnits("cm");
  await enterLine("-25,0","-5,0");
  await enterLine("-25,0","-10,15");
  await click(button("Arc",ribbon),"angular arc");
  await enterShape("Arc",["20,0","6","0,90"]);
  await saved();
  for(const {picks,pos} of [{picks:[[400,350],[350,250]],pos:[380,295]},{picks:[[742,308]],pos:[780,270]}]){
    await openCommands("DAN");
    await key("Enter",13);
    await until(()=>evaluate("Boolean(document.querySelector('[data-dimension-controls]'))"),"DAN controls");
    await pause(350);
    for(const pick of picks) await clickPoint(await svgPoint(...pick));
    const location=await svgPoint(...pos);
    await mouse("mouseMoved",location);
    await until(()=>evaluate("Boolean(document.querySelector('svg:not([data-draft-geometry]) [data-dimension=angular]'))"),"angular preview");
    await clickPoint(location);
    await saved();
  }
  const angles=["45.00°","90.00°"];
  assert.deepEqual(await labels(),angles);
  await evaluate("window.angleFile='';const origAngle=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(v=>window.angleFile=v);return origAngle(blob)}");
  await click(button("Save Drawing File"),"save angular");
  const angleFile=JSON.parse(await until(()=>evaluate("window.angleFile"),"angular archive"));
  assert.equal(angleFile.version,9);
  await reloadHome();
  await click(nameSelector(angleFile.document.id),"reopen angles");
  await until(()=>evaluate(dims+".length===2"),"angular reload");
  assert.deepEqual(await labels(),angles);
  await pause(350);
  await clickPoint(await svgPoint(425,350));
  await openCommands("BLOCK");
  await key("Enter",13);
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-name]'))"),"block controls");
  const blockField=(attr,value)=>evaluate("(()=>{const el=document.querySelector('[data-block-"+attr+"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'"+value+"');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await blockField("name","عارضة");
  await pause(350);
  await clickPoint(await svgPoint(250,350));
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-scale]'))"),"definition and INSERT");
  await blockField("scale","0.75");
  await blockField("angle","90");
  await pause(350);
  const insertAt=await svgPoint(560,520);
  await mouse("mouseMoved",insertAt);
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-preview] polyline'))"),"block preview");
  await clickPoint(insertAt);
  const blockDrawing="document.querySelector('[data-draft-geometry] [data-block] polyline')";
  await until(()=>evaluate("Boolean("+blockDrawing+")"),"inserted block");
  await saved();
  await click(button("Undo Drawing Edit",ribbon),"undo insert");
  await until(()=>evaluate("!"+blockDrawing),"no insert");
  await click(button("Redo Drawing Edit",ribbon),"redo insert");
  await saved();
  await reloadHome();
  await click(nameSelector(angleFile.document.id),"reopen block");
  await until(()=>evaluate("Boolean("+blockDrawing+")"),"restored block");
  const blockPoints=await evaluate("Array.from("+blockDrawing+".points,p=>[p.x,p.y])");
  assert(Math.abs(blockPoints[1][0]-blockPoints[0][0])<.001);
  assert(Math.abs(blockPoints[1][1]-blockPoints[0][1]+150)<.001);
  console.log("PASS BLOCK and INSERT, Arabic name, preview, scale, rotation, undo, redo and reopening");
  assert.equal(JSON.parse((await readLocal(angleFile.document.id)).current).version,10);
  await pause(350);
  await clickPoint(await svgPoint(560,445));
  await openCommands("BLOCK");
  await key("Enter",13);
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-name]'))"),"nested block controls");
  await blockField("name","إطار");
  await pause(350);
  await clickPoint(await svgPoint(560,520));
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-scale]'))"),"nested insert");
  await blockField("scale","1.5");
  await blockField("angle","-90");
  await pause(350);
  const nestedAt=await svgPoint(600,550);
  await mouse("mouseMoved",nestedAt);
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-preview] polyline'))"),"nested preview");
  await clickPoint(nestedAt);
  await saved();
  await reloadHome();
  await click(nameSelector(angleFile.document.id),"reopen nested drawing");
  const nestedShape="document.querySelector('[data-draft-geometry] [data-block=إطار] polyline')";
  await until(()=>evaluate("Boolean("+nestedShape+")"),"nested rendering");
  const nestedPoints=await evaluate("Array.from("+nestedShape+".points,p=>[p.x,p.y])");
  assert(Math.abs(nestedPoints[1][0]-nestedPoints[0][0]-225)<.001);
  assert(Math.abs(nestedPoints[1][1]-nestedPoints[0][1])<.001);
  assert.equal(JSON.parse((await readLocal(angleFile.document.id)).current).version,11);
  await printPdf("cad-angular-nested-dimensions.pdf",angles.map(text=>({text,direction:"ltr",anchor:"middle"})));
  await cdp("Page.navigate",{url});
  await until(()=>evaluate("Boolean("+home+")"),"home after nested print");
  await click(nameSelector(angleFile.document.id),"nested explode test");
  await until(()=>evaluate("Boolean("+nestedShape+")"),"nested block ready");
  await pause(350);
  await clickPoint(await svgPoint(710,550));
  await openCommands("X");
  await key("Enter",13);
  await until(()=>evaluate("document.querySelectorAll('[data-draft-geometry] [data-block=عارضة]').length===2"),"explode one nesting level");
  await saved();
  await click(button("Undo Drawing Edit",ribbon),"undo outer explode");
  await until(()=>evaluate("Boolean("+nestedShape+")"),"restored outer block");
  await clickPoint(await svgPoint(710,550));
  await key("Delete",46);
  await until(()=>evaluate("!"+nestedShape),"delete only outer instance");
  await saved();
  console.log("PASS nested v11, transformed preview, PDF, one-level explode and undo");
  await pause(350);
  await clickPoint(await svgPoint(560,445));
  await openCommands("X");
  await key("Enter",13);
  await until(()=>evaluate("!"+blockDrawing),"explode selected block");
  await saved();
  await click(button("Undo Drawing Edit",ribbon),"undo explode");
  await until(()=>evaluate("Boolean("+blockDrawing+")"),"restore reference");
  await click(button("Redo Drawing Edit",ribbon),"redo explode");
  await until(()=>evaluate("!"+blockDrawing),"restore exploded geometry");
  await saved();
  await reloadHome();
  await click(nameSelector(angleFile.document.id),"reopen exploded drawing");
  await until(async()=>await shapeCount("line")===3,"exploded line after reload");
  const explodedDoc=JSON.parse((await readLocal(angleFile.document.id)).current).document;
  assert.equal(explodedDoc.blocks[0].name,"عارضة");
  assert.equal(explodedDoc.entities.at(-1).type,"line");
  assert(!explodedDoc.entities.some(e=>e.type==="insert"));
  console.log("PASS EXPLODE, undo, redo and saved independent line");
  await printPdf("cad-angular-dimensions.pdf",angles.map(text=>({text,direction:"ltr",anchor:"middle"})));
  console.log("PASS angular line and arc measurements, v9 and PDF");
  await cdp("Page.navigate",{url});
  await until(() => evaluate("Boolean(" + home + ")"), "reload for exploded DXF");
  await click(nameSelector(angleFile.document.id),"open DXF test drawing");
  await until(async()=>await shapeCount("line")===3,"three lines for DXF");
  await pause(350);
  await evaluate("window.dimensionDxf='';const captureDXF=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type==='application/dxf')b.text().then(t=>window.dimensionDxf=t);return captureDXF(b)}");
  await tab("Export");
  await click(button("Export Drawing Entities",ribbon),"export angular dimensions");
  const dimensionDxf=await until(()=>evaluate("window.dimensionDxf"),"angular dimension DXF");
  assert.equal(dimensionDxf.split("\n0\nDIMENSION\n").length-1,2);
  fs.writeFileSync(path.join(scratch,"angular-6h.dxf"),dimensionDxf);
  await tab("View");
  // Remove dimensions to isolate the subsequent block exchange test.
  for(const [x,y] of [[380,295],[780,270]]){
    await clickPoint(await svgPoint(x,y));
    await key("Delete",46);
    await saved();
  }
  assert.deepEqual(await labels(),[]);
  await openCommands("INSERT");
  await key("Enter",13);
  await until(()=>evaluate("Boolean(document.querySelector('[data-block-controls] select'))"),"choose nested reference");
  await evaluate("(()=>{const s=document.querySelector('[data-block-controls] select');s.value='إطار';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await blockField("scale","1.5");
  await blockField("angle","-90");
  await pause(350);
  await clickPoint(await svgPoint(600,550));
  await until(()=>evaluate("Boolean("+nestedShape+")"),"native nested instance before DXF export");
  await saved();
  await evaluate("window.explodedDXF='';const createDXF=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type==='application/dxf')b.text().then(t=>window.explodedDXF=t);return createDXF(b)}");
  await tab("Export");
  await click(button("Export Drawing Entities",ribbon),"export exploded geometry");
  const explodedDXF=await until(()=>evaluate("window.explodedDXF"),"exploded DXF");
  assert.equal(("\n"+explodedDXF.split("\n2\nENTITIES\n").at(-1)).split("\n0\nLINE\n").length-1,3);
  assert.equal(explodedDXF.split("\n0\nINSERT\n").length-1,2);
  assert(explodedDXF.includes("عارضة") && explodedDXF.includes("إطار"));
  await back();
  await upload("exploded.dxf",explodedDXF,"application/dxf");
  await until(()=>evaluate("document.querySelector('[data-dxf-import-report] summary')?.textContent.includes('5 entities')"),"DXF reader counts three lines, one arc and one nested insert");
  console.log("PASS exploded DXF round trip");
  await reloadHome();
  await until(()=>evaluate("Boolean("+home+")"),"hatch home");
  await click(button("Rectangle",home),"new fill drawing");
  await until(()=>evaluate("Boolean("+shapeForm("Rectangle")+")"),"rectangle form");
  await setUnits("cm");
  await enterShape("Rectangle",["-24,-15","24,15"]);
  await click(button("Circle",ribbon),"opening");
  await enterShape("Circle",["0,0","8"]);
  await saved();
  await openCommands("H");
  await key("Enter",13);
  await until(()=>evaluate("Boolean(document.querySelector('[data-hatch-controls]'))"),"hatch tool");
  await pause(350);
  await clickPoint(await svgPoint(260,350));
  await clickPoint(await svgPoint(580,350));
  await until(()=>evaluate("Boolean(document.querySelector('[data-hatch-area]'))"),"net area");
  const hatchArea=await evaluate("document.querySelector('[data-hatch-area]').textContent");
  assert(Math.abs(parseFloat(hatchArea)-(1440-64*Math.PI))<.00001,hatchArea);
  await evaluate("for(const [type,v] of [['color','#2563eb'],['range','35']]){const el=document.querySelector('[data-hatch-controls] input[type='+type+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}))}");
  await click(query("[data-apply-hatch]"),"apply solid hatch");
  const hatchNode="document.querySelector('[data-draft-geometry] [data-hatch]')";
  await until(()=>evaluate("Boolean("+hatchNode+")"),"committed hatch");
  await saved();
  await click(button("Undo Drawing Edit",ribbon),"undo fill");
  await until(()=>evaluate("!"+hatchNode),"removed fill");
  await click(button("Redo Drawing Edit",ribbon),"redo fill");
  await saved();
  await evaluate("window.fillFile='';const originalFill=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type==='application/json')b.text().then(t=>window.fillFile=t);return originalFill(b)}");
  await click(button("Save Drawing File"),"save hatch");
  const hatchFile=JSON.parse(await until(()=>evaluate("window.fillFile"),"fill archive"));
  assert.equal(hatchFile.version,12);
  await reloadHome();
  await click(nameSelector(hatchFile.document.id),"reopen fill");
  await until(()=>evaluate("Boolean("+hatchNode+")"),"restored hatch");
  assert.equal(await evaluate(hatchNode+".getAttribute('fill')"),"#2563eb");
  assert.equal(await evaluate(hatchNode+".getAttribute('fill-opacity')"),"0.65");
  await tab("Export");
  const exportHatch=async (pattern,output)=>{
    await tab("Export");
    await evaluate("(()=>{window.hatchDxf='';const create=URL.createObjectURL.bind(URL);URL.createObjectURL=b=>{if(b.type==='application/dxf')b.text().then(t=>window.hatchDxf=t);return create(b)}})()");
    await click(button("Export Drawing Entities",ribbon),"export "+pattern);
    const data=await until(()=>evaluate("window.hatchDxf"),"download "+pattern);
    assert(data.includes("\nHATCH\n") && data.includes("\n2\n"+pattern+"\n"));
    await printPdf(output,[]);
    await cdp("Page.navigate",{url});
    await until(()=>evaluate("Boolean("+home+")"),"reopen exported hatch");
    await upload(pattern+".dxf",data,"application/dxf");
    await until(()=>evaluate("document.querySelector('[data-dxf-import-report] summary')?.textContent.includes('3 entities')"),"read hatch and both boundaries");
    await until(()=>evaluate("Boolean("+stage+".querySelector('canvas'))"),"hatch canvas");
    await pause(400);
    await tab("Export");
    await click(button("Export DXF",ribbon),"protect imported hatches");
    await until(()=>evaluate("document.body.innerText.includes('preserve imported hatches')"),"prevent silent hatch loss");
    await printPdf("cad-hatch-roundtrip-"+pattern+".pdf",[]);
  };
  await exportHatch("SOLID","cad-solid-hatch.pdf");
  console.log("PASS SOLID fill, circular hole, area, appearance, undo/redo, reload, DXF and print");
  await cdp("Page.navigate",{url});
  await until(()=>evaluate("Boolean("+home+")"),"linear hatch home");
  await click(nameSelector(hatchFile.document.id),"reopen v12 for line pattern");
  await until(()=>evaluate("Boolean("+hatchNode+")"),"solid before replacement");
  await pause(350);
  await clickPoint(await svgPoint(340,350));
  await key("Delete",46);
  await until(()=>evaluate("!"+hatchNode),"remove solid only");
  await openCommands("HATCH");
  await key("Enter",13);
  await until(()=>evaluate("Boolean(document.querySelector('[data-hatch-mode]'))"),"pattern selector");
  await evaluate("(()=>{const s=document.querySelector('[data-hatch-mode]');s.value='linear';s.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await pause(350);
  await clickPoint(await svgPoint(260,350));
  await clickPoint(await svgPoint(580,350));
  const hatchField=(name,v)=>evaluate("(()=>{const el=document.querySelector('[data-hatch-"+name+"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'"+v+"');el.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await hatchField("spacing","0");
  await until(()=>evaluate("document.querySelector('[data-apply-hatch]').disabled"),"reject zero pitch");
  await hatchField("spacing","١٫٥");
  await hatchField("angle","٣٠");
  await until(()=>evaluate("Boolean(document.querySelector('[data-hatch-preview] pattern[data-pitch]'))"),"live line preview");
  assert.equal(await evaluate("document.querySelector('[data-hatch-area]').textContent"),hatchArea);
  await click(query("[data-apply-hatch]"),"commit hatch lines");
  await saved();
  await click(button("Undo Drawing Edit",ribbon),"undo line hatch");
  await until(()=>evaluate("!"+hatchNode),"removed hatch");
  await click(button("Redo Drawing Edit",ribbon),"redo line hatch");
  await saved();
  const lineArchive=JSON.parse((await readLocal(hatchFile.document.id)).current);
  assert.equal(lineArchive.version,13);
  assert.deepEqual(lineArchive.document.entities.at(-1).hatch.lines,{angle:30,spacing:15});
  await reloadHome();
  await click(nameSelector(hatchFile.document.id),"reopen v13");
  await until(()=>evaluate("Boolean(document.querySelector('[data-draft-geometry] [data-hatch=linear]'))"),"linear fill after reload");
  await exportHatch("_USER","cad-linear-hatch.pdf");
  console.log("PASS linear hatch pitch, Arabic numbers, area, undo/redo, v12 to v13 and PDF");
  await cdp("Page.navigate",{url});
  await until(() => evaluate("Boolean(" + home + ")"), "reload for native print");
  await click(button("New Drawing", home), "create native drawing for PDF");
  await until(() => evaluate("Boolean(" + stage + ")"), "native drawing canvas ready");
  await openCommands("DT");
  await key("Enter",13);
  await pause(250);
  await pointer(.5,.65);
  const editor = query("[data-text-editor]");
  const single = query("[data-single-text]");
  await until(() => evaluate(`Boolean(${editor}?.open)`),"text properties dialog");
  const fillText = (name,value) => evaluate(`(()=>{const field=${editor}.querySelector('[name="${name}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(value)});field.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await fillText("text","CAD-17 تجريبي");
  await fillText("height","٠");
  assert(await evaluate(`${editor}.querySelector('button[type=submit]').disabled`));
  await fillText("height","٢٢");
  await click(button("Apply",editor),"insert text");
  await until(() => evaluate(`${single}?.getAttribute('direction')==='ltr'`),"Latin first text");
  await saved();
  const selectLabel = async () => {
    await pause(350);
    if (!await evaluate("Boolean("+button("Text Properties")+")")) {
      await clickPoint(await evaluate(`(()=>{const r=${single}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`));
    }
    await click(button("Text Properties"),"edit existing text");
  };
  await selectLabel();
  await fillText("text","cancel this");
  await key("Escape",27);
  await until(() => evaluate(`!${editor}`),"cancel text changes");
  assert.equal(await evaluate(`${single}.textContent`),"CAD-17 تجريبي");
  await selectLabel();
  const arabicLine = "مِقْطَعٌ عَرَبِيّ (CAD-57) ١٢";
  await fillText("text",arabicLine);
  await fillText("angle","١٥");
  await click(query('[data-align="center"]'),"center label");
  await click(button("Apply",editor),"edit label");
  await saved();
  await click(button("Undo Drawing Edit",ribbon),"undo text");
  await until(() => evaluate(`${single}?.textContent==='CAD-17 تجريبي'`),"previous text");
  await click(button("Redo Drawing Edit",ribbon),"redo text");
  await saved();
  await evaluate("window.textDownload='';const origText=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/json')blob.text().then(v=>window.textDownload=v);return origText(blob)}");
  await click(button("Save Drawing File"),"download styled label");
  const textFile = JSON.parse(await until(()=>evaluate("window.textDownload"),"text snapshot"));
  assert.equal(textFile.version,5);
  assert.deepEqual(textFile.document.entities[0].textStyle,{height:22,angle:15,align:"center"});
  await reloadHome();
  await click(nameSelector(textFile.document.id),"reopen styled text");
  await until(() => evaluate(`Boolean(${single})`),"saved text");
  assert.equal(await evaluate(`${single}.textContent`),arabicLine);
  assert.match(await evaluate(`${single}.getAttribute('transform')`),/^rotate\(-15 /);
  console.log("PASS single TEXT direction, Arabic numbers, size, alignment, rotation, cancellation, undo, redo, v5 and reopening");
  await tab("Markup");
  await click(button("Multiline Text", ribbon), "native multiline text");
  await pause(350);
  await pointer(0.28,0.30);
  const area=query("[data-text-editor] textarea");
  await until(()=>evaluate(`document.activeElement===${area}`),"paragraph editor focused");
  await cdp("Input.insertText",{text:"بِتّ"});
  await key("ArrowRight",39);
  assert.equal(await evaluate(`${area}.selectionStart`),2);
  await key("Delete",46);
  assert.equal(await evaluate(`${area}.value`),"بِ");
  await key("Backspace",8);
  assert.equal(await evaluate(`${area}.value`),"");
  const paragraphText="مِقْطَعٌ عَرَبِيّ (CAD-42) لوحة المداخل والمخارج\nLevel 02 مدخل";
  await cdp("Input.insertText",{text:paragraphText+"X!"});
  await key("ArrowLeft",37);
  await key("Backspace",8);
  await key("Delete",46);
  assert.equal(await evaluate(`${area}.value`),paragraphText);
  await fillText("width","١٨٠");
  await fillText("spacing","٠");
  assert(await evaluate(`${editor}.querySelector('button[type=submit]').disabled`));
  await fillText("spacing","١٫٦");
  await fillText("angle","٨");
  await click(button("Apply",editor),"insert MTEXT");
  const rows="[...document.querySelectorAll('text[data-mtext]')]";
  await until(()=>evaluate(`${rows}.length>=3`),"soft wrapped rows");
  await saved();
  await reloadHome();
  await click(nameSelector(textFile.document.id),"reopen paragraphs");
  await until(()=>evaluate(`${rows}.length>=3`),"restored rows");
  const rendered=await evaluate(`${rows}.map(n=>[n.textContent,n.getAttribute('direction'),n.dataset.paragraph])`);
  assert.equal(rendered.map(r=>r[0]).join(""),paragraphText.replace(/\n/g,""));
  assert(rendered.every(([,dir,index])=>dir===(index==="0"?"rtl":"ltr")));
  const storedParagraph=JSON.parse((await readLocal(textFile.document.id)).current);
  assert.equal(storedParagraph.version,6);
  assert.deepEqual(storedParagraph.document.entities[1].textStyle.paragraph,{width:180,spacing:1.6});
  await pause(350);
  await clickPoint(await evaluate(`(()=>{const r=${rows}[0].getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`));
  await click(button("Text Properties"),"edit paragraph");
  assert.equal(await evaluate(`${area}.value`),paragraphText);
  await fillText("width","٤٠٠");
  await click(button("Apply",editor),"widen paragraph");
  await until(()=>evaluate(`${rows}.length===2`),"paragraph reflows");
  await click(button("Undo Drawing Edit",ribbon),"undo reflow");
  await until(()=>evaluate(`${rows}.length>=3`),"restore original wrap");
  await saved();
  console.log("PASS MTEXT insertion, Arabic editing, directions, wrapping, v6, reopening and undo");
  await back();
  const legacy=JSON.parse(native);
  const edge={id:"legacy-label",type:"mtext",layerId:"0",color:"#0d9488",points:[{x:.98,y:-.12}],text:"EDGE-91 مدخل قديم"};
  legacy.document.entities=[edge];
  await upload("legacy-label.cadstudio",JSON.stringify(legacy),"application/json");
  await until(()=>evaluate(`${rows}[0]?.textContent==="EDGE-91 مدخل قديم"`),"read v1 label unchanged");
  await saved();
  await back();
  storedParagraph.document.entities.push(edge,{...edge,id:"top-label",points:[{x:.03,y:-.02}],text:"TOP-92 مخطط",textStyle:{height:18,angle:25,align:"left"}});
  await upload("edge-labels.cadstudio",JSON.stringify(storedParagraph),"application/json");
  await until(()=>evaluate(`${rows}.some(n=>n.textContent.includes("EDGE-91"))`),"edge labels loaded");
  await saved();
  await pause(350);
  await printPdf("cad-app-arabic-native.pdf", [{text:"مِقْطَعٌ", direction:"rtl", anchor:"end"},{text:"CAD-57",direction:"rtl",anchor:"middle"}]);
  console.log("Native PDF extraction and search",JSON.stringify(await searchPrinted("native")));
  await cdp("Page.navigate",{url});
  await until(() => evaluate("Boolean(" + home + ")"), "reload drawing workspace after printing");
  await click(button("New Drawing",home), "create drawing for text numbering");
  await until(() => evaluate("Boolean(" + stage + ")"), "numbering canvas ready");
  await tab("View");
  const numbering = button("Text Numbering", ribbon);
  await click(numbering, "activate text numbering");
  const numbers = "Array.from(document.querySelectorAll('[data-single-text]'), node => node.textContent)";
  const numberingPanel = query('[aria-label="Text Numbering"].cad-numeric-panel');
  const setSequence = value => evaluate(`(()=>{
    const input=${numberingPanel}.querySelector('[inputmode=numeric]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await until(() => evaluate(`Boolean(${numberingPanel})`),"sequence controls ready");
  await setSequence("-1");
  await pointer(.38,.45);
  assert.deepEqual(await evaluate(numbers), []);
  await setSequence("٠١");
  await pointer(.38,.45);
  await until(() => evaluate(`${numbers}.includes("A-01")`), "first padded label");
  await pointer(.62,.7);
  await until(() => evaluate(`${numbers}.includes("A-02")`), "incremented label");
  await key("Escape",27);
  await until(() => evaluate(`!${numberingPanel}`), "exit numbering");
  await click(button("Undo Drawing Edit",ribbon), "undo second label");
  await until(() => evaluate(`${numbers}.includes("A-01") && !${numbers}.includes("A-02")`), "undo only last label");
  console.log("PASS sequential editable text numbering, zero padding, Escape and undo");
  assert.deepEqual(errors, []);
  console.log("PASS native Arabic text survives the application print path without a DXF background");
}

run().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => {
  if (socket?.readyState === WebSocket.OPEN && chrome?.exitCode === null) {
    socket.send(JSON.stringify({id: 999999, method: "Browser.close"}));
    await Promise.race([new Promise(resolve => chrome.once("exit", resolve)), pause(4000)]);
  }
  socket?.close();
  if (chrome?.pid && chrome.exitCode === null) spawnSync("taskkill.exe", ["/pid", String(chrome.pid), "/t", "/f"], {stdio:"ignore", windowsHide:true});
  server.close();
  const resolved = fs.realpathSync(profile);
  assert.equal(path.dirname(resolved).toLowerCase(), profileRoot.toLowerCase());
  assert(path.basename(resolved).startsWith("cad-browser-"));
  await fs.promises.rm(resolved, {recursive:true, force:true, maxRetries:8, retryDelay:250});
});
