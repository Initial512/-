"""Read APK v2 certificate DER fingerprint; does not assert cryptographic validity."""
import sys,struct,hashlib,json
b=open(sys.argv[1],'rb').read();end=b.rfind(b'PK\x05\x06');central=struct.unpack_from('<I',b,end+16)[0]
assert b[central-16:central]==b'APK Sig Block 42'
size=struct.unpack_from('<Q',b,central-24)[0];start=central-size-8
assert struct.unpack_from('<Q',b,start)[0]==size
pos=start+8;v2=None
while pos<central-24:
 n=struct.unpack_from('<Q',b,pos)[0];pos+=8;kind=struct.unpack_from('<I',b,pos)[0]
 if kind==0x7109871a:v2=b[pos+4:pos+n]
 pos+=n
assert v2

def field(data,pos=0):
 n=struct.unpack_from('<I',data,pos)[0];return data[pos+4:pos+4+n],pos+4+n
signers,_=field(v2);signer,_=field(signers);signed,_=field(signer);_,p=field(signed);certs,_=field(signed,p);cert,_=field(certs)
fingerprint=hashlib.sha256(cert).hexdigest()
expected='f14d413fb4103b8aa61a017101016b08fbc49418ad334fee8bca360d6e83769e'
print(json.dumps({'apkV2CertificateSha256':fingerprint,'expected013CertificateSha256':expected,'sameAs013':fingerprint==expected,'cryptographicSignatureVerification':'NOT_VERIFIED'},indent=2))
assert fingerprint==expected
