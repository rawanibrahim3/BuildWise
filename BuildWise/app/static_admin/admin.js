/* BuildWise admin: usage and insights. Loaded only by /admin/. */
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const NAMES={property:"Property Agent",investment:"Investment Agent",planning:"Project Planning Agent",workforce:"Workforce Agent",budget:"Budget Agent",risk:"Risk Agent",material:"Material Agent",report:"Decision & Report Agent"};
const csvSafe=v=>{if(v==null)return"";let t=String(v);if(typeof v==="string"&&/^[=+\-@\t\r]/.test(t))t="'"+t;return'"'+t.replace(/"/g,'""')+'"'};
function when(iso){const d=new Date(iso);return isNaN(d)?"–":d.toLocaleString("en-GB",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit",second:"2-digit"})}
/* The admin key is only needed away from the server's own computer. It stays in this browser tab only. */
const authHeaders=(extra={})=>{let k="";try{k=sessionStorage.getItem("bw_admin")||""}catch(e){}return k?{...extra,"X-Admin-Key":k}:extra};
