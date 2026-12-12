import http.client, json, time, uuid, sys

BASE='127.0.0.1:'+ (sys.argv[1] if len(sys.argv)>1 else '8787')
run=uuid.uuid4().hex[:10]
checks=0
def register(name):
    email=f'qa_{run}_{name}@example.test'
    raw=json.dumps({'name':name,'email':email,'password':'py-test-pass-123'}).encode()
    c=http.client.HTTPConnection(BASE,timeout=30)
    c.request('POST','/api/auth/register',body=raw,headers={'Connection':'close','Origin':'http://'+BASE,'Content-Type':'application/json','Content-Length':str(len(raw))})
    r=c.getresponse(); b=r.read(); code=r.status
    set_cookies=r.headers.get_all('Set-Cookie') or []
    c.close()
    assert code==201,(name,code,b[:300])
    cookie=next(v.split(';')[0] for v in set_cookies if v.startswith('yunhe_session='))
    return {'id':json.loads(b)['user']['id'],'cookie':cookie}

alice,bob,charlie=[register(x) for x in ['alice','bob','charlie']]
def req(user,path,method='GET',data=None,status=200,origin='http://'+BASE,raw=None,ctype=None):
    headers={'Connection':'close'}
    if user: headers['Cookie']=user['cookie']
    if method!='GET' and origin: headers['Origin']=origin
    if data is not None: raw=json.dumps(data).encode(); ctype='application/json'
    if ctype: headers['Content-Type']=ctype
    if method!='GET': headers['Content-Length']=str(len(raw or b''))
    c=http.client.HTTPConnection(BASE,timeout=30)
    c.request(method,path,body=raw,headers=headers)
    r=c.getresponse(); b=r.read(); code=r.status; h=dict(r.getheaders()); c.close()
    assert code in ([status] if isinstance(status,int) else status),(method,path,code,b[:500])
    try: value=json.loads(b)
    except: value=b.decode()
    return value,h
def state(u): return req(u,'/api/state')[0]
def folder(u,n,p=None): return req(u,'/api/files','POST',{'kind':'folder','name':n,'parentId':p},201)[0]['id']
def patch(u,f,v,status=200): return req(u,'/api/files/'+f,'PATCH',v,status)
def upload(u,n,p=None,status=201):
    boundary='----yunhe'+uuid.uuid4().hex
    raw=(f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{n}"\r\nContent-Type: text/plain\r\n\r\nhello collaboration\r\n'+(f'--{boundary}\r\nContent-Disposition: form-data; name="parentId"\r\n\r\n{p}\r\n' if p else '')+f'--{boundary}--\r\n').encode()
    return req(u,'/api/files','POST',status=status,raw=raw,ctype='multipart/form-data; boundary='+boundary)[0]
def ok(label):
    global checks
    checks+=1; print(f'PASS {checks}: {label}',flush=True)

req(None,'/api/state',status=401)
ok('Anonymous access denied')
a,b,c=state(alice),state(bob),state(charlie)
assert len({a['workspace']['id'],b['workspace']['id'],c['workspace']['id']})==3
ok('Three independent user workspaces')
root=folder(alice,'Project'); nested=folder(alice,'Nested',root)
f=upload(alice,'sample.txt',nested)['id']
content,h=req(alice,'/api/files/'+f)
assert content=='hello collaboration'
assert h.get('content-disposition',h.get('Content-Disposition','')).startswith('attachment;')
ok('Real upload and safe download')
for method,data in [('GET',None),('PATCH',{'name':'hack'}),('DELETE',None)]: req(bob,'/api/files/'+f,method,data,404)
req(bob,'/api/files/'+f+'/comments',status=404)
patch(alice,root,{'parentId':nested},400)
req(alice,'/api/files','POST',{'kind':'folder','name':'csrf'},403,origin='https://other.invalid')
req(alice,'/api/files','POST',{'kind':'folder','name':'Project'},409)
ok('Space isolation, cycles, CSRF and duplicate names')
token=req(alice,'/api/invites','POST',{'role':'viewer'},201)[0]['token']
req(bob,'/api/join','POST',{'token':token})
assert state(bob)['workspace']['role']=='viewer'
req(bob,'/api/files/'+f)
upload(bob,'blocked.txt',status=403)
patch(bob,f,{'name':'blocked'},403)
req(bob,'/api/files/'+f+'/comments','POST',{'body':'blocked'},403)
req(bob,'/api/invites','POST',{'role':'editor'},403)
patch(bob,f,{'starred':True})
assert next(x for x in state(bob)['files'] if x['id']==f)['starred']
assert not next(x for x in state(alice)['files'] if x['id']==f)['starred']
ok('Viewer restrictions and personal stars')
editorToken=req(alice,'/api/invites','POST',{'role':'editor'},201)[0]['token']
req(charlie,'/api/join','POST',{'token':editorToken})
ef=upload(charlie,'editor.txt',root)['id']
patch(charlie,ef,{'name':'renamed.txt'})
req(charlie,'/api/files/'+f+'/comments','POST',{'body':'Review complete'},201)
assert req(bob,'/api/files/'+f+'/comments')[0]['comments'][0]['body']=='Review complete'
req(charlie,'/api/members/'+bob['id'],'DELETE',status=403)
ok('Editor upload, rename, comments and admin restrictions')
separate=upload(alice,'separate.txt',nested)['id']; patch(alice,separate,{'trashed':True})
patch(alice,root,{'trashed':True}); req(alice,'/api/files/'+f,status=404)
patch(alice,root,{'trashed':False}); req(alice,'/api/files/'+f)
assert next(x for x in state(alice)['files'] if x['id']==separate)['trashed']
ok('Folder trash and restore retain earlier deletions')
req(alice,'/api/members/'+charlie['id'],'PATCH',{'role':'viewer'})
req(charlie,'/api/join','POST',{'token':editorToken})
assert state(charlie)['workspace']['role']=='viewer'
req(alice,'/api/members/'+bob['id'],'DELETE')
req(bob,'/api/join','POST',{'token':token},410)
assert state(bob)['workspace']['id']==b['workspace']['id']
ok('Downgrade and removal resist old invitation replay')
req(alice,'/api/members/'+alice['id'],'DELETE',status=403)
patch(alice,root,{'trashed':True}); req(alice,'/api/files/'+root,'DELETE')
assert not any(x['id']==f for x in state(alice)['files'])
ok('Owner protection and permanent folder deletion')
req(charlie,'/api/workspaces','PATCH',{'id':c['workspace']['id']})
assert state(charlie)['workspace']['id']==c['workspace']['id']
req(bob,'/api/workspaces','PATCH',{'id':a['workspace']['id']},403)
ok('Workspace switching enforces membership')
print(f'All {checks} integration groups passed',flush=True)
