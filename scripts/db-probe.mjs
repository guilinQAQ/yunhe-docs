
const base="http://127.0.0.1:5173"; const email="dbtest-"+Date.now()+"@example.test";
const r=await fetch(base+"/api/auth/register",{method:"POST",headers:{origin:base,"content-type":"application/json"},body:JSON.stringify({name:"DB",email,password:"Testpass123"})});
const cookie=(r.headers.getSetCookie?.()||[]).map(v=>v.split(";")[0]).find(v=>v.startsWith("yunhe_session=")); const auth={origin:base,cookie,"content-type":"application/json"};
for(const [label,url,payload] of [["doc","/api/documents",{name:"DB doc",template:"blank"}],["sheet","/api/sheets",{name:"DB sheet"}]]){const res=await fetch(base+url,{method:"POST",headers:auth,body:JSON.stringify(payload)});console.log(label,res.status,await res.text());}
