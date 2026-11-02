import zipfile,struct,json,sys
z=zipfile.ZipFile(sys.argv[1]);results=[];all_methods=[]
for name in z.namelist():
 if not(name.startswith('classes') and name.endswith('.dex')):continue
 d=z.read(name);u=lambda o:struct.unpack_from('<I',d,o)[0]
 def leb(p):
  v=0;s=0
  while True:
   x=d[p];p+=1;v|=(x&127)<<s
   if not x&128:return v,p
   s+=7
 strings=[]
 for i in range(u(56)):
  p=u(u(60)+i*4);_,p=leb(p);strings.append(d[p:d.index(b'\0',p)].decode('utf8','replace'))
 types=[strings[u(u(68)+i*4)] for i in range(u(64))]
 methods=[strings[u(u(92)+i*8+4)] for i in range(u(88))]
 def refs(code):
  if not code:return [],[]
  n=u(code+12);units=struct.unpack_from('<'+'H'*n,d,code+16);p=0;ss=[];cc=[]
  while p<n:
   word=units[p];op=word&255
   if op==0 and word>>8:
    payload=word>>8
    if payload==1:w=4+units[p+1]*2
    elif payload==2:w=2+units[p+1]*4
    elif payload==3:w=4+(units[p+1]*(units[p+2]|units[p+3]<<16)+1)//2
    else:break
   elif op in [3,6,9,0x14,0x17,0x1b,0x24,0x25,0x26,0x2a,0x2b,0x2c,0xfc,0xfd] or 0x6e<=op<=0x72 or 0x74<=op<=0x78:w=3
   elif op==0x18:w=5
   elif op in [0xfa,0xfb]:w=4
   elif op in [2,5,8,0x13,0x15,0x16,0x19,0x1a,0x1c,0x1f,0x20,0x22,0x23,0x29,0xfe,0xff] or 0x2d<=op<=0x3d or 0x44<=op<=0x6d or 0x90<=op<=0xaf or 0xd0<=op<=0xe2:w=2
   else:w=1
   if op==0x1a:ss.append(strings[units[p+1]])
   if op==0x1b:ss.append(strings[units[p+1]|units[p+2]<<16])
   if op in [0x1c,0x22]:cc.append(types[units[p+1]])
   p+=w
  return ss,cc
 for i in range(u(96)):
  c=u(100)+i*32;desc=types[u(c)];superidx=u(c+8);supertype=types[superidx] if superidx!=0xffffffff else None
  p=u(c+24)
  if not p:continue
  sizes=[]
  for _ in range(4):v,p=leb(p);sizes.append(v)
  for _ in range(sizes[0]+sizes[1]):_,p=leb(p);_,p=leb(p)
  mr=[]
  for size in sizes[2:]:
   index=0
   for _ in range(size):
    diff,p=leb(p);index+=diff;_,p=leb(p);code,p=leb(p)
    ss,cc=refs(code)
    all_methods.append({'dex':name,'class':desc,'method':methods[index],'strings':ss,'classReferences':cc})
    if 'Lexpo/modules/nativeconfig/NativeConfigPackage;' in cc or any(s in ['NativeConfig','getSnapshot','configurationSequence','ExpoModulesPackageList','RNDatePickerAndroid','RNDateTimePicker','RNTimePickerAndroid'] for s in ss) or 'ExpoModulesPackageList' in desc or 'nativeconfig' in desc or 'datetimepicker' in desc.lower():
     mr.append({'method':methods[index],'strings':ss,'classReferences':cc})
  if mr:results.append({'dex':name,'class':desc,'superclass':supertype,'methods':mr})
modules={m['class'] for m in all_methods if 'NativeConfig' in m['strings']}
registrations=[m for m in all_methods if modules.intersection(m['classReferences']) or 'Lexpo/modules/nativeconfig/NativeConfigPackage;' in m['classReferences']]
pickerRegistrations=[m for m in all_methods if any(ref.startswith('Lcom/reactcommunity/rndatetimepicker/') for ref in m['classReferences'])]
print(json.dumps({'pickerRegistrations':pickerRegistrations,'moduleClasses':sorted(modules),'registrations':registrations,'moduleAndPickerMethods':results},indent=2,ensure_ascii=False))
