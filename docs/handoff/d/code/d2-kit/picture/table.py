import json; from PIL import Image, ImageChops
rows=json.load(open("/tmp/claude-0/s/479666850261/scratchpad/dspec/try/d2-kit/picture/rows.json")); same=0
for r in rows:
    if r[4]=="same": same+=1; continue
    a,b=(Image.open(f"{r[5]}-{w}.png").convert("RGB") for w in("old","new"))
    if a.size!=b.size: print(*r[:5],"size",a.size,b.size); continue
    d=ImageChops.difference(a,b); n=sum(1 for p in d.getdata() if max(p)>8); print(*r[:5],"pixels",n,"of",a.size[0]*a.size[1],"box",d.getbbox())
print("same:",same,"of",len(rows))
