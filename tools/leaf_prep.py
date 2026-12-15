import json, math, numpy as np
from PIL import Image, ImageFilter
D='/tmp/leafset/LeafSet024_1K-PNG_'
col=np.asarray(Image.open(D+'Color.png').convert('RGB')).astype(np.float32)/255
a=np.asarray(Image.open(D+'Opacity.png').convert('L')).astype(np.float32)/255
nrm=Image.open(D+'NormalGL.png').convert('RGB')
rough=Image.open(D+'Roughness.png').convert('L')
S=1024; cell=S/3; K=12
leaves=[]
for r in range(3):
  for c in range(3):
    x0,y0=int(c*cell),int(r*cell); x1,y1=int((c+1)*cell),int((r+1)*cell)
    m=a[y0:y1,x0:x1]>0.5
    ys,xs=np.nonzero(m)
    # blade only: drop the petiole by using rows where width > 8% of max width
    bot=ys.max(); top=ys.min()
    cy=(ys.mean()); cx=xs.mean()
    pts=[]
    for k in range(K):
      th=-math.pi/2+2*math.pi*k/K   # k=0 -> base(down in image is +y) ; handle below
      dx=math.cos(th); dy=-math.sin(th)  # image y down; th=-90 => dy=+1 (down=base)
      last=0
      for t in np.arange(0,cell,0.5):
        px=int(cx+dx*t); py=int(cy+dy*t)
        if px<0 or py<0 or px>=m.shape[1] or py>=m.shape[0]: break
        if m[py,px]: last=t
      t=last*0.985
      if k==0:
        wd=m.sum(1); mw=wd.max(); yy=int(cy)
        while yy<m.shape[0]-1 and wd[yy]>0.12*mw: yy+=1
        t=(yy-cy)
      pts.append((cx+dx*t+x0, cy+dy*t+y0))
    # leaf coords: base(y=0)=bottom of blade pts[0], tip (y=1)=pts[K/2]
    by=pts[0][1]; ty=pts[K//2][1]; L=by-ty
    ccx=cx+x0
    geo=[[round((px-ccx)/L,4), round((by-py)/L,4)] for px,py in pts]
    uv=[[round(px/S,4), round(1-py/S,4)] for px,py in pts]
    cen=[round((cx+x0-ccx)/L,4), round((by-(cy+y0))/L,4)]; cuv=[round((cx+x0)/S,4), round(1-(cy+y0)/S,4)]
    leaves.append({'p':geo,'uv':uv,'c':cen,'cuv':cuv})
json.dump(leaves,open('/tmp/leafwork/leaves.json','w'))
# color: luminance normalized over leaf area, then dilate into background
lum=(col*np.array([0.2126,0.7152,0.0722])).sum(2)
mean=(lum*(a>0.5)).sum()/(a>0.5).sum()
g=np.clip(lum/mean*0.9,0,1)
# dilation by repeated blur of premultiplied
pm=g*a; aa=a.copy()
out=g*(a>0.5)
filled=a>0.5
for rad in [2,4,8,16,32]:
  bp=np.asarray(Image.fromarray((pm*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad))).astype(np.float32)/255
  ba=np.asarray(Image.fromarray((aa*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(rad))).astype(np.float32)/255
  v=np.where(ba>0.02,bp/np.maximum(ba,1e-3),0)
  sel=(~filled)&(ba>0.02)
  out[sel]=v[sel]; filled|=sel
out[~filled]=0.8
Image.fromarray((np.clip(out,0,1)*255).astype(np.uint8)).resize((512,512),Image.LANCZOS).save('/home/claude/tree-app/leaf/leafset024_gray.jpg',quality=88)
# normal: flatten outside
n=np.asarray(nrm).astype(np.float32)
flat=np.array([128,128,255],np.float32)
w=np.asarray(Image.fromarray((a*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)[...,None]/255
n=n*w+flat*(1-w)
Image.fromarray(n.astype(np.uint8)).resize((512,512),Image.LANCZOS).save('/home/claude/tree-app/leaf/leafset024_normal.jpg',quality=90)
rough.resize((256,256),Image.LANCZOS).save('/home/claude/tree-app/leaf/leafset024_rough.jpg',quality=88)
print(json.dumps(leaves[0])[:300]); print(mean)
