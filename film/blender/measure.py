import bpy, sys, os, math
sys.path.insert(0, os.path.dirname(__file__))
from body import build_body
bpy.ops.wm.read_factory_settings(use_empty=True)
ob = build_body(); vs = [v.co.copy() for v in ob.data.vertices]
for z in [1.62,1.55,1.50,1.46,1.42,1.38,1.30,1.20,1.10,1.00,0.90,0.80]:
    sl = [v for v in vs if abs(v.z-z)<0.01 and abs(v.x)<0.24]
    if sl: print('z',z,'x',round(min(v.x for v in sl),3),round(max(v.x for v in sl),3),'y',round(min(v.y for v in sl),3),round(max(v.y for v in sl),3))
for s in (1,-1):
    arm=[v for v in vs if s*v.x>0.25 and v.z>0.8]
    for xx in [0.25,0.35,0.45,0.55]:
        sl=[v for v in arm if abs(s*v.x-xx)<0.01]
        if sl: print('arm',s,xx,'z',round(min(v.z for v in sl),3),round(max(v.z for v in sl),3),'y',round(min(v.y for v in sl),3),round(max(v.y for v in sl),3))
sh=[v for v in vs if v.z>1.35 and abs(v.x)<0.3]
print('top shoulder x at z1.45', sorted(round(v.x,3) for v in vs if abs(v.z-1.45)<0.006)[:3], sorted(round(v.x,3) for v in vs if abs(v.z-1.45)<0.006)[-3:])
