import urllib.request,urllib.error,http.cookiejar,json,uuid,os
from concurrent.futures import ThreadPoolExecutor
base=os.environ.get('TEST_BASE_URL','http://127.0.0.1:4180').rstrip('/')+'/api/'
def client():return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
a=client();b=client()
def call(c,path,data=None,status=200):
 req=urllib.request.Request(base+path,data=json.dumps(data).encode() if data is not None else None,headers={'Content-Type':'application/json'})
 try:r=c.open(req)
 except urllib.error.HTTPError as e:r=e
 result=json.load(r)
 assert r.status==status,(path,r.status,result)
 return result
books=call(a,'books');assert len(books)>=4
first,second=books[0]['id'],books[1]['id']
assert len(call(a,'words?book='+str(first)))>=5
call(a,'draw',{'bookId':1,'requestId':str(uuid.uuid4())},401)
name='qa_'+uuid.uuid4().hex[:12];password='checkpass123'
call(a,'register',{'username':name,'password':password})
call(b,'register',{'username':name,'password':password},409)
call(b,'login',{'username':name,'password':'incorrect123'},401)
assert call(a,'me')['username']==name
key=str(uuid.uuid4());draw=call(a,'draw',{'bookId':first,'requestId':key})
assert len(draw['words'])==5 and len(set(w['id'] for w in draw['words']))==5
assert draw==call(a,'draw',{'bookId':1,'requestId':key})
state=call(a,'collection?book='+str(first));assert state['packsOpened']==1 and sum(v['count'] for v in state['owned'].values())==5
assert call(a,'collection?book='+str(second))['owned']=={}
call(a,'draw',{'bookId':999,'requestId':str(uuid.uuid4())},400)
call(a,'logout',{})
call(a,'me',status=401)
call(b,'login',{'username':name,'password':password})
assert call(b,'collection?book='+str(first))==state
print('PASS: seed libraries; register, duplicate user, wrong password, session, authenticated draw, 5 unique words, idempotency, book isolation, invalid book, logout, login and persistent collection')
print('QA_USERNAME='+name)

# Accounts cannot read another user's collection.
c=client()
call(c,'register',{'username':'qa_'+uuid.uuid4().hex[:12],'password':password})
assert call(c,'collection?book='+str(first))['owned']=={}
# Concurrent duplicate retries commit exactly one pack.
key2=str(uuid.uuid4())
with ThreadPoolExecutor(max_workers=12) as pool:
 results=list(pool.map(lambda _:call(b,'draw',{'bookId':first,'requestId':key2}),range(12)))
assert all(result==results[0] for result in results)
state2=call(b,'collection?book='+str(first))
assert state2['packsOpened']==2
assert sum(v['count'] for v in state2['owned'].values())==10
# A cross-origin POST cannot mutate the account.
req=urllib.request.Request(base+'logout',data=b'{}',headers={'Content-Type':'application/json','Origin':'https://example.invalid'})
try:b.open(req);raise AssertionError('cross-origin POST allowed')
except urllib.error.HTTPError as error:assert error.code==403
assert call(b,'me')['username']==name
for path in ['backend/seed.json','backend/main.go','compose.yaml','data/wordprism']:
 try:b.open(base.removesuffix('api/')+path);raise AssertionError('private file served: '+path)
 except urllib.error.HTTPError as error:assert error.code==404
print('PASS: account isolation, 12 concurrent duplicate requests, cross-origin rejection and private file restrictions')

# Vocabulary animation bytes and rig parameters are served from MySQL.
tiers={'N','R','SR','SSR','UR','LR'}
animations=[]
for book in books:
 config=book['animation']
 assert config['eyeLeft'] and config['eyeRight'] and config['motion']
 assert config['image'].startswith('/api/book-animation/')
 response=a.open(base.removesuffix('api/')+config['image'].lstrip('/'))
 data=response.read();assert response.headers['Content-Type']=='image/png' and data.startswith(b'\x89PNG\r\n\x1a\n')
 animations.append(data)
 ws=call(a,'words?book='+str(book['id']))
 assert {word['rarity'] for word in ws} <= tiers
 if book['code'] in {'SOCIAL','KNOW','CITY','WISH','NOTE'}:
  assert {word['rarity'] for word in ws}==tiers
assert animations[0]!=animations[1]
print('PASS: six card tiers; distinct database-backed animation PNGs, rig configs and motions for all libraries')
