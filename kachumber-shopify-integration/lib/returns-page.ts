// The customer page, as one self-contained document: behind Shopify's app proxy, Next.js's own
// script and style files would be looked up on the storefront and not found.
import { REASONS, type Settings } from "./returns";

const CSS = `
:root{--ink:#0a0a0a;--mute:#6a6a66;--line:#dedcd6;--bg:#f6f5f1;--red:#c8102e;--card:#fff}
*{box-sizing:border-box}html,body{margin:0}
body{background:var(--bg);color:var(--ink);font:400 16px/1.5 Inter,"Helvetica Neue",Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;min-height:100vh;display:flex;flex-direction:column}
a{color:inherit}button,input,select,textarea{font:inherit;color:inherit}
[hidden]{display:none!important}
.top{background:var(--ink);color:#fff;display:flex;justify-content:space-between;align-items:center;padding:18px 24px}
.top a{text-decoration:none}.mark{font-weight:900;font-size:20px;letter-spacing:-.04em}.back{font-size:13px;font-weight:600}
main{width:100%;max-width:720px;margin:0 auto;padding:56px 24px 80px;flex:1}
h1{font-size:clamp(44px,11vw,84px);line-height:.88;letter-spacing:-.055em;font-weight:900;text-transform:uppercase;margin:0 0 20px}
h2{font-size:22px;line-height:1.1;letter-spacing:-.03em;font-weight:900;text-transform:uppercase;margin:48px 0 16px}
.lead{color:var(--mute);max-width:46ch;margin:0 0 36px}
label.f,.f{display:block;font-size:13px;font-weight:600;margin:0 0 18px}
.f input,.f select,.f textarea{display:block;width:100%;margin-top:7px;padding:14px;border:1px solid #b9b7b0;background:var(--card);border-radius:0;font-size:16px;font-weight:400;min-height:52px}
.f textarea{min-height:92px;resize:vertical}
:focus-visible{outline:3px solid var(--red);outline-offset:2px}
.btn{display:block;width:100%;border:0;background:var(--ink);color:#fff;font-weight:800;padding:17px 20px;min-height:56px;cursor:pointer;text-align:center;text-decoration:none;border-radius:0}
.btn:hover{background:#2a2a2a}.btn:disabled{opacity:.45;cursor:default}
.link{background:none;border:0;padding:10px 0;font-size:14px;font-weight:600;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.err{background:#fbe6e8;border-left:4px solid var(--red);padding:14px 16px;margin:0 0 20px;font-size:15px}
.info{background:var(--card);border-left:4px solid var(--ink);padding:14px 16px;margin:0 0 20px;font-size:15px}
.meta{color:var(--mute);font-size:14px;margin:0}
.seg{display:grid;grid-template-columns:1fr 1fr;border:0;padding:0;margin:0 0 20px;gap:10px;min-width:0}
.seg label{position:relative;border:1px solid var(--line);background:var(--card);padding:16px;cursor:pointer;display:block}
.seg input,.size input,.pick input.hid{position:absolute;opacity:0;inset:0;width:100%;height:100%;cursor:pointer;margin:0}
.seg b{display:block;font-size:17px;font-weight:800;letter-spacing:-.01em}.seg span{font-size:13px;color:var(--mute)}
.seg label:has(input:checked){background:var(--ink);color:#fff;border-color:var(--ink)}.seg label:has(input:checked) span{color:#c9c9c4}
label:has(input:focus-visible){outline:3px solid var(--red);outline-offset:2px}
.item{background:var(--card);border:1px solid var(--line);margin-bottom:10px}.item.on{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.pick{display:grid;grid-template-columns:72px 1fr 24px;gap:16px;align-items:center;padding:14px;cursor:pointer;position:relative}
.pick img,.ph{width:72px;height:84px;object-fit:contain;background:#f1f0ec;display:block}
.pick b{display:block;font-size:15px;line-height:1.25;overflow-wrap:anywhere}.pick .box{width:24px;height:24px;accent-color:var(--ink);margin:0}
.item.off{opacity:.55}.item.off .pick{cursor:default}
.more{padding:4px 14px 6px}
.sizes{border:0;padding:0;margin:0 0 18px;display:flex;flex-wrap:wrap;gap:8px;min-width:0}.sizes legend{font-size:13px;font-weight:600;margin-bottom:7px;padding:0}
.size{position:relative;min-width:54px;min-height:48px;padding:0 14px;display:flex;align-items:center;justify-content:center;border:1px solid #b9b7b0;font-weight:700;font-size:15px}
.size:has(input:checked){background:var(--ink);color:#fff;border-color:var(--ink)}.size.out{color:#8b8b86;text-decoration:line-through;border-style:dashed;background:#f4f3ef}
.photos{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 20px}.photo{position:relative;width:88px;height:88px}.photo img{width:88px;height:88px;object-fit:cover;display:block}
.photo button{position:absolute;top:0;right:0;width:32px;height:32px;border:0;background:var(--ink);color:#fff;cursor:pointer;font-size:18px;line-height:1}
.add{width:88px;height:88px;border:1px dashed #8b8b86;display:flex;align-items:center;justify-content:center;text-align:center;font-size:13px;font-weight:600;cursor:pointer;position:relative;background:var(--card)}
.add input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}
.sum{border-top:2px solid var(--ink);margin:28px 0 20px;padding:16px 0 0}.sum div{display:flex;justify-content:space-between;gap:16px;padding:4px 0}.sum .big{font-size:20px;font-weight:900;letter-spacing:-.02em}
.req{background:var(--card);border:1px solid var(--line);padding:20px;margin-bottom:12px}.req header{display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap}
.req h3{margin:0;font-size:18px;font-weight:900;letter-spacing:-.02em}.state{font-size:13px;font-weight:800;padding:4px 9px;background:var(--ink);color:#fff}
.state.requested{background:#e9e7e0;color:var(--ink)}.state.rejected{background:var(--red)}.state.cancelled{background:#8b8b86;color:#fff}.state.completed{background:#12663a}
.req ul{list-style:none;margin:14px 0;padding:0}.req li{padding:3px 0}.req .steps{border-top:1px solid var(--line);margin:16px 0 0;padding-top:12px;font-size:14px}
.steps li{display:grid;grid-template-columns:112px 1fr;gap:12px;padding:5px 0}.steps time{color:var(--mute)}
.pay{margin:14px 0 0;padding:14px;background:var(--bg)}.pay .btn{margin-top:12px}
footer{border-top:1px solid var(--line);padding:22px 24px;text-align:center;font-size:14px;color:var(--mute)}
@media(max-width:480px){main{padding:40px 18px 64px}.top{padding:16px 18px}.seg label{padding:13px}.steps li{grid-template-columns:1fr;gap:0}}
@media(prefers-reduced-motion:no-preference){.btn,.size,.seg label{transition:background .12s,color .12s}}
`;

// No backticks or template placeholders in here. All customer data goes in as text, never HTML.
const JS = String.raw`
(function(){
var C=JSON.parse(document.getElementById("cfg").textContent),app=document.getElementById("app");
var api=location.pathname.replace(/\/+$/,"")+"/api",KEY="kchReturns";
var S={token:null,data:null,type:"exchange",picked:{},photos:[],note:"",busy:false,err:"",done:""};
function h(tag,props){var e=document.createElement(tag),i,k,c;props=props||{};
 for(k in props){if(props[k]==null||props[k]===false)continue;
  if(k.slice(0,2)==="on")e.addEventListener(k.slice(2),props[k]);else if(k==="text")e.textContent=props[k];else if(k==="checked"||k==="disabled"||k==="value"||k==="selected")e[k]=props[k];else e.setAttribute(k,props[k]===true?"":props[k]);}
 for(i=2;i<arguments.length;i++){c=arguments[i];if(c==null||c===false)continue;(Array.isArray(c)?c:[c]).forEach(function(x){if(x)e.appendChild(typeof x==="string"?document.createTextNode(x):x);});}
 return e;}
function rs(n){return "₹"+Number(n).toLocaleString("en-IN",{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2});}
function when(v,time){return new Date(v).toLocaleString("en-IN",time?{day:"numeric",month:"short",hour:"numeric",minute:"2-digit",timeZone:"Asia/Kolkata"}:{day:"numeric",month:"short",timeZone:"Asia/Kolkata"});}
function save(t){S.token=t;try{t?sessionStorage.setItem(KEY,t):sessionStorage.removeItem(KEY);}catch(e){}}
function call(action,body){
 return fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({action:action,token:S.token},body||{}))})
 .then(function(r){return r.json();}).catch(function(){throw new Error("We couldn't reach the server. Check your connection and try again.");})
 .then(function(j){if(!j.ok){var e=new Error(j.error||"Something went wrong. Please try again.");e.ended=j.ended;throw e;}return j;});}
function fail(e){S.busy=false;S.err=e.message;if(e.ended){save(null);S.data=null;}draw();var b=document.querySelector(".err");if(b){b.focus();b.scrollIntoView({block:"center"});}}
function errBox(){return S.err?h("div",{"class":"err",role:"alert",tabindex:"-1",text:S.err}):null;}
function reset(){S.picked={};S.photos=[];S.note="";}

function start(){
 var f=h("form",{onsubmit:function(ev){ev.preventDefault();if(S.busy)return;S.busy=true;S.err="";var o=f.order.value,c=f.contact.value;S.form=[o,c];b.disabled=true;b.textContent="Finding your order…";
  call("verify",{order:o,contact:c}).then(function(j){S.busy=false;S.form=null;save(j.token);S.data=j;S.done="";reset();draw();scrollTo(0,0);}).catch(fail);}},
  h("label",{"class":"f"},"Order number",h("input",{name:"order",required:true,inputmode:"text",autocomplete:"off",placeholder:"#17700",value:S.form?S.form[0]:""})),
  h("label",{"class":"f"},"Email or phone used on the order",h("input",{name:"contact",required:true,autocomplete:"email",value:S.form?S.form[1]:""})));
 var b=h("button",{"class":"btn",text:"Find my order"});f.appendChild(b);
 return [h("h1",{text:"Swap it or send it back"}),h("p",{"class":"lead",text:"Exchange for another size, get store credit, or check on a request you've already made. Requests open for "+C.hours+" hours after delivery."}),errBox(),f];}

function reqCard(r){
 var cancel=r.status==="requested"&&h("button",{"class":"link",type:"button",text:"Cancel this request",onclick:function(){if(S.busy||!confirm("Cancel request "+r.ref+"?"))return;S.busy=true;S.err="";
  call("cancel",{ref:r.ref}).then(function(j){S.busy=false;S.data=j;S.done="";draw();}).catch(fail);}});
 var open=["completed","rejected","cancelled"].indexOf(r.status)<0;
 return h("article",{"class":"req"},h("header",{},h("h3",{text:r.ref}),h("span",{"class":"state "+r.status,text:r.statusLabel})),
  h("p",{"class":"meta",text:(r.type==="exchange"?"Exchange":"Store credit")+" · "+when(r.created_at)}),
  h("ul",{},r.items.map(function(i){return h("li",{text:i.title+(i.from?" · "+i.from:"")+(i.to?" → "+i.to:"")});})),
  h("p",{text:r.statusText,style:"margin:0"}),
  r.pickup_date&&(r.status==="pickup_scheduled"||r.status==="picked_up")&&h("p",{style:"margin:8px 0 0"},h("b",{text:"Pickup: "+when(r.pickup_date+"T12:00:00+05:30")}),r.pickup_details?" · "+r.pickup_details:""),
  r.type==="return"&&r.credit_issued!=null&&h("p",{style:"margin:8px 0 0"},h("b",{text:"Store credit: "+rs(r.credit_issued)})),
  r.type==="return"&&r.credit_issued==null&&open&&h("p",{"class":"meta",style:"margin-top:8px",text:"Estimated store credit: "+rs(r.credit_estimate)}),
  r.replacement_ref&&h("p",{style:"margin:8px 0 0"},h("b",{text:"Replacement order: "+r.replacement_ref})),
  r.charge>0&&open&&h("div",{"class":"pay"},h("b",{text:"Exchange charge "+rs(r.charge)+(r.charge_status==="paid"?" · Paid":r.charge_status==="waived"?" · Waived":"")}),
   r.charge_status==="unpaid"&&(r.payment_link?h("a",{"class":"btn",href:r.payment_link,target:"_blank",rel:"noopener",text:"Pay "+rs(r.charge)}):h("div",{"class":"meta",text:"We'll share how to pay once it's approved."}))),
  h("ul",{"class":"steps"},r.events.map(function(e){return h("li",{},h("time",{datetime:e.at,text:when(e.at,true)}),h("span",{},h("b",{text:e.label}),e.message?" — "+e.message:""));})),cancel);}

function itemCard(p){
 var sel=S.picked[p.key],on=!!sel;
 var cb=h("input",{type:"checkbox","class":"box",checked:on,disabled:p.taken,onchange:function(){if(cb.checked)S.picked[p.key]={reason:"",size:""};else delete S.picked[p.key];S.err="";redraw("k-"+p.key);},id:"k-"+p.key});
 var card=h("div",{"class":"item"+(on?" on":"")+(p.taken?" off":"")},h("label",{"class":"pick"},p.image?h("img",{src:p.image+(p.image.indexOf("?")<0?"?":"&")+"width=160",alt:"",loading:"lazy"}):h("span",{"class":"ph"}),
  h("span",{},h("b",{text:p.title}),h("span",{"class":"meta",text:[p.variantTitle,rs(p.price)].filter(Boolean).join(" · ")+(p.taken?" · Request already open":"")})),cb));
 if(on){
  var fault=sel.reason&&C.reasons[sel.reason].fault;
  var s=h("select",{id:"r-"+p.key,onchange:function(){sel.reason=s.value;if(sel.size===p.variantId&&!C.reasons[s.value].fault)sel.size="";redraw("r-"+p.key);}},h("option",{value:"",text:"Choose a reason",disabled:true,selected:!sel.reason}),
   Object.keys(C.reasons).map(function(k){return h("option",{value:k,text:C.reasons[k].label,selected:sel.reason===k});}));
  var m=h("div",{"class":"more"},h("label",{"class":"f"},"Reason",s));
  if(S.type==="exchange"){
   var opts=p.sizes.filter(function(v){return v.id!==p.variantId||fault;});
   m.appendChild(opts.length?h("fieldset",{"class":"sizes"},h("legend",{text:"New size"}),opts.map(function(v,n){return h("label",{"class":"size"+(v.available?"":" out"),title:v.available?null:"Sold out"},v.title,h("input",{type:"radio",id:"s-"+p.key+"-"+n,name:"s-"+p.key,"aria-label":v.title+(v.available?"":", sold out"),disabled:!v.available,checked:sel.size===v.id,onchange:function(){sel.size=v.id;redraw("s-"+p.key+"-"+n);}}));}))
    :h("p",{"class":"meta",style:"margin-bottom:16px",text:"No other sizes to exchange for. Choose store credit instead."}));}
  card.appendChild(m);}
 return card;}

function shrink(file){return new Promise(function(ok,no){var u=URL.createObjectURL(file),im=new Image();im.onerror=function(){URL.revokeObjectURL(u);no(new Error("That photo couldn't be opened. Try a JPG or PNG."));};
 im.onload=function(){var k=Math.min(1,1400/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.max(1,Math.round(im.width*k));c.height=Math.max(1,Math.round(im.height*k));var x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);
  var q=.8,d=c.toDataURL("image/jpeg",q);while(d.length>1100000&&q>.3){q-=.15;d=c.toDataURL("image/jpeg",q);}ok(d);};im.src=u;});}

function photoBox(){
 var inp=h("input",{type:"file",accept:"image/*",multiple:true,id:"add-photo","aria-label":"Add photos",onchange:function(){S.err="";
  Array.from(inp.files).slice(0,3-S.photos.length).reduce(function(p,f){return p.then(function(){return shrink(f).then(function(d){if(S.photos.length<3)S.photos.push(d);});});},Promise.resolve()).then(function(){redraw("add-photo");}).catch(fail);}});
 return h("div",{"class":"photos"},S.photos.map(function(d,i){return h("div",{"class":"photo"},h("img",{src:d,alt:"Photo "+(i+1)}),h("button",{type:"button","aria-label":"Remove photo "+(i+1),text:"×",onclick:function(){S.photos.splice(i,1);redraw("add-photo");}}));}),
  S.photos.length<3&&h("div",{"class":"add"},"Add photo",inp));}

function requestForm(){
 var d=S.data,free=d.items.filter(function(p){return !p.taken;});
 if(d.order.blocked)return [h("div",{"class":"info",text:d.order.blocked})];
 if(!d.items.length||!free.length)return [];
 var keys=Object.keys(S.picked),charge=0,credit=0,faulty=false,ready=keys.length>0;
 keys.forEach(function(k){var x=S.picked[k],p=d.items.filter(function(i){return i.key===k;})[0],f=x.reason&&C.reasons[x.reason].fault;faulty=faulty||f;if(!f)charge+=d.charges.exchange;credit+=Math.max(0,p.price-(f?0:d.charges.deduction));if(!x.reason||(S.type==="exchange"&&!x.size))ready=false;});
 function kind(v,t,sub){return h("label",{},h("input",{type:"radio",name:"kind",id:"kind-"+v,checked:S.type===v,onchange:function(){S.type=v;S.err="";redraw("kind-"+v);}}),h("b",{text:t}),h("span",{text:sub}));}
 var note=h("textarea",{maxlength:"1000",oninput:function(){S.note=note.value;}});note.value=S.note;
 var out=[h("h2",{text:"New request"}),errBox(),
  h("fieldset",{"class":"seg","aria-label":"What would you like?"},kind("exchange","Exchange","New size, "+rs(d.charges.exchange)+" per item"),kind("return","Store credit","Less "+rs(d.charges.deduction)+" per item")),
  d.items.map(itemCard)];
 if(keys.length)out.push(h("div",{style:"margin-top:24px"},h("div",{"class":"f",style:"margin-bottom:8px",text:faulty?"Photos of the problem (helps us approve it faster)":"Photos (optional)"}),photoBox(),h("label",{"class":"f"},"Anything else? (optional)",note)),
  h("div",{"class":"sum"},S.type==="exchange"?h("div",{"class":"big"},h("span",{text:"Exchange charge"}),h("span",{text:charge?rs(charge):"Free"})):h("div",{"class":"big"},h("span",{text:"Estimated store credit"}),h("span",{text:rs(credit)})),
   h("p",{"class":"meta",text:S.type==="exchange"?(charge?"You pay after we approve it. Nothing is charged now.":"No charge when the item is damaged or wrong."):"Final credit is confirmed once we've checked the item. Returns are store credit only, not refunds."})),
  h("button",{"class":"btn",type:"button",disabled:!ready||S.busy,text:S.busy?"Sending…":"Send request",onclick:function(){if(S.busy)return;S.busy=true;S.err="";draw();
   call("create",{type:S.type,items:keys.map(function(k){return {key:k,reason:S.picked[k].reason,size:S.type==="exchange"?S.picked[k].size:null};}),note:S.note,photos:S.photos}).then(function(j){S.busy=false;S.data=j;S.done=j.ref;reset();draw();scrollTo(0,0);}).catch(fail);}}));
 return out;}

function order(){
 var d=S.data,o=d.order;
 return [h("h1",{text:S.done?"Request sent":"Order "+o.name}),
  S.done?h("p",{"class":"lead"},"Your reference is ",h("b",{text:S.done}),". Come back here with your order number any time to see updates. Keep the item unworn, with its tags on."):
   h("p",{"class":"lead",text:(o.deliveredAt?"Delivered "+when(o.deliveredAt)+". ":"Ordered "+when(o.placedAt)+". ")+(o.closesAt&&!o.blocked?"Requests close "+when(o.closesAt,true)+".":"")}),
  (o.blocked||!d.items.some(function(p){return !p.taken;}))&&errBox(),
  d.requests.length&&h("h2",{text:d.requests.length>1?"Your requests":"Your request",style:"margin-top:0"}),d.requests.map(reqCard),requestForm(),
  h("button",{"class":"link",type:"button",style:"margin-top:28px",text:"Look up a different order",onclick:function(){save(null);S.data=null;S.done="";S.err="";reset();draw();scrollTo(0,0);}})];}

function add(x){if(Array.isArray(x))x.forEach(add);else if(x)app.appendChild(x);}
function draw(){app.textContent="";add(S.data?order():start());}
function redraw(id){var y=scrollY;draw();scrollTo(0,y);var e=document.getElementById(id);if(e)e.focus({preventScroll:true});}
try{S.token=sessionStorage.getItem(KEY);}catch(e){}
if(S.token)call("view").then(function(j){S.data=j;draw();}).catch(function(){save(null);draw();});else draw();
})();`;

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function portalHtml(nonce: string, s: Settings) {
  const cfg = JSON.stringify({ reasons: REASONS, hours: s.windowHours }).replace(/</g, "\\u003c");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Exchanges & returns – Kachumber</title><style>${CSS}</style></head><body>
<div class="top"><a class="mark" href="/">KACHUMBER</a><a class="back" href="/">Back to shop</a></div>
<main id="app"><p class="meta">Loading…</p><noscript>This page needs JavaScript. Please turn it on, or message us on WhatsApp.</noscript></main>
<footer>Need help? <a href="https://wa.me/${esc(s.whatsapp)}" target="_blank" rel="noopener">WhatsApp us</a></footer>
<script type="application/json" id="cfg">${cfg}</script><script nonce="${nonce}">${JS}</script></body></html>`;
}
