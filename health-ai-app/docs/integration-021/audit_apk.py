import struct,zipfile,json,sys,hashlib
p=sys.argv[1]
z=zipfile.ZipFile(p)
assert z.testzip() is None
b=z.read('AndroidManifest.xml')
u16=lambda o:struct.unpack_from('<H',b,o)[0]
u32=lambda o:struct.unpack_from('<I',b,o)[0]
strings=[];elements=[];off=u16(2)
while off<len(b):
    typ=u16(off);header=u16(off+2);size=u32(off+4)
    assert size>=header and size>0
    if typ==1:
        n=u32(off+8);flags=u32(off+16);start=u32(off+20)
        def length8(pos):
            x=b[pos];return (((x&127)<<8)|b[pos+1],pos+2) if x&128 else (x,pos+1)
        for i in range(n):
            pos=off+start+u32(off+header+4*i)
            if flags&256:
                _,pos=length8(pos);nbytes,pos=length8(pos);value=b[pos:pos+nbytes].decode('utf-8')
            else:
                length=u16(pos);pos+=2
                if length&32768:length=((length&32767)<<16)|u16(pos);pos+=2
                value=b[pos:pos+length*2].decode('utf-16le')
            strings.append(value)
    if typ==0x102:
        name=strings[u32(off+20)];astart=u16(off+24);asize=u16(off+26);count=u16(off+28);attrs={}
        for i in range(count):
            a=off+16+astart+i*asize;key=strings[u32(a+4)];raw=u32(a+8);t=b[a+15];v=u32(a+16)
            if raw!=0xffffffff:value=strings[raw]
            elif t==3:value=strings[v]
            elif t==18:value=bool(v)
            else:value=v
            attrs[key]=value
        elements.append({'tag':name,'attributes':attrs})
    off+=size
manifest=next(e['attributes'] for e in elements if e['tag']=='manifest')
permissions=[e['attributes'].get('name') for e in elements if e['tag']=='uses-permission']
application=next(e['attributes'] for e in elements if e['tag']=='application')
classNames=set();dex=b''
for name in z.namelist():
    if not (name.startswith('classes') and name.endswith('.dex')): continue
    d=z.read(name);dex+=d
    read=lambda o:struct.unpack_from('<I',d,o)[0]
    stringOffset=read(60);typeOffset=read(68)
    for i in range(read(96)):
        typeIndex=read(read(100)+i*32)
        strIndex=read(typeOffset+4*typeIndex)
        pos=read(stringOffset+4*strIndex)
        while d[pos]&128:pos+=1
        pos+=1
        classNames.add(d[pos:d.index(b'\x00',pos)].decode('utf8','replace'))

need=['Lexpo/modules/nativeconfig/NativeConfigModule;','Lexpo/modules/nativeconfig/NativeConfigPackage;','Lexpo/modules/nativeconfig/NativeConfigState;','NativeConfig','getSnapshot','applicationId','native-test-mock']
result={'file':p,'bytes':__import__('os').path.getsize(p),'sha256':hashlib.sha256(open(p,'rb').read()).hexdigest(),'manifest':manifest,'permissions':permissions,'application':application,'dexMarkers':{n:n.encode() in dex for n in need},'nativeClassDefinitions':sorted(n for n in classNames if 'nativeconfig' in n.lower()),'nativeTestBundleMarker':any(b'native-test-mock' in z.read(n) for n in z.namelist() if n.endswith('.bundle')),'zipEntries':len(z.namelist()),'zipIntegrity':'PASS'}
assert manifest['package']=='com.aihealth.mvp',manifest
assert manifest['versionName']=='0.2.1' and manifest['versionCode']==6,manifest
assert 'android.permission.INTERNET' in permissions,permissions
assert not result['nativeTestBundleMarker']
assert application.get('allowBackup') is False
assert not application.get('debuggable',False)
assert not any(n.startswith(('.git/','photos/','backups/')) or n.endswith(('.sqlite','.db','.keystore')) for n in z.namelist())
print(json.dumps(result,indent=2,ensure_ascii=False))
