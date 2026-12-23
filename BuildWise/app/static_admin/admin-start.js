/* Admin page: show the key form when this computer is not trusted, otherwise load the insights. */
window.onAdminDenied=()=>{$("gate").hidden=false;$("insights").hidden=true};
window.onAdminOk=()=>{$("gate").hidden=true;$("insights").hidden=false};
$("gateForm").addEventListener("submit",e=>{e.preventDefault();
  try{sessionStorage.setItem("bw_admin",$("adminKey").value.trim())}catch(err){}
  $("gateMsg").textContent="";loadInsights().then(()=>{if(!$("gate").hidden)$("gateMsg").textContent="That key was not accepted."})});
loadInsights();
