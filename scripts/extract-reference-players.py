from PIL import Image,ImageDraw
from pathlib import Path
import json,shutil
src=Path('assets/players/supplied-reference.png')
im=Image.open(src).convert('RGBA');out=Path('assets/players')

polygons={
'nick':[(82,16),(102,16),(102,19),(107,19),(107,24),(110,24),(110,34),(106,34),(106,45),(103,48),(110,49),(111,47),(113,47),(113,28),(116,24),(126,23),(130,27),(131,38),(127,44),(123,48),(118,48),(117,53),(119,53),(119,57),(114,61),(109,61),(109,68),(108,70),(111,72),(111,81),(115,82),(115,92),(95,92),(93,88),(91,88),(91,92),(73,92),(73,83),(77,81),(77,72),(74,69),(70,69),(67,65),(67,58),(71,54),(74,51),(78,49),(82,48),(79,45),(77,45),(77,35),(73,35),(72,32),(72,24),(76,22),(81,21)],
'rival':[(229,102),(246,102),(246,105),(253,105),(253,109),(257,109),(257,112),(260,112),(260,124),(256,124),(256,136),(253,139),(258,140),(264,144),(264,148),(268,151),(268,166),(260,169),(257,167),(257,178),(262,180),(263,191),(241,192),(239,188),(237,192),(219,192),(218,180),(222,178),(222,166),(226,166),(226,157),(222,157),(222,153),(216,153),(216,150),(211,150),(211,146),(208,144),(207,139),(201,137),(198,136),(195,135),(192,131),(190,128),(190,116),(195,113),(198,111),(204,111),(208,114),(209,118),(212,118),(213,125),(213,137),(218,140),(225,140),(229,138),(225,135),(222,132),(222,124),(218,124),(218,112),(223,111),(223,106),(229,106)]}
bounds={'nick':(65,15,133,94),'rival':(188,101,270,194)}
# These are opaque pixels sampled directly from the supplied image, not regenerated artwork.
meta={}
for name,points in polygons.items():
 mask=Image.new('L',im.size);ImageDraw.Draw(mask).polygon(points,fill=255)
 cut=im.copy();cut.putalpha(mask)
 # Remove blue court visible through the original racket strings, leaving original string pixels.
 hole=(118,29,129,44) if name=='nick' else (195,117,211,134)
 for y in range(hole[1],hole[3]):
  for x in range(hole[0],hole[2]):
   r,g,b,a=cut.getpixel((x,y))
   if b>r+18 and g>r+10 and 60<b<155 and g<110 and r<65:cut.putpixel((x,y),(r,g,b,0))
 # The supplied opponent is partly occluded by the court's glass rail. Clone only that hidden
 # 7px band from its immediately adjacent original shirt/arm rows; do not invent a new design.
 if name=='rival':
  for y in range(155,162):
   for x in range(222,268):
    sample_y=153 if y<159 else 163
    col=im.getpixel((x,sample_y))
    if mask.getpixel((x,y)):cut.putpixel((x,y),col)
 cut=cut.crop(bounds[name]);cut.save(out/(name+'.png'))
 meta[name]={'bounds_in_reference':bounds[name],'foot_anchor':[27,77] if name=='nick' else [53,91], 'height':76 if name=='nick' else 89}
(out/'source.json').write_text(json.dumps({'source':'supplied-reference.png','method':'Original RGBA pixels with hand-traced transparency mask; no generated/repainted character. Rival rail occlusion repaired from adjacent original rows.','sprites':meta},indent=2))
# Split off the supplied racket arm, so hit animation moves original pixels instead of redrawing them.
arms={
 'nick':[(106,49),(111,48),(113,45),(113,28),(116,23),(126,23),(132,27),(132,40),(126,47),(119,49),(119,58),(114,62),(109,62),(105,57)],
 'rival':[(188,110),(211,110),(216,137),(224,141),(226,149),(221,156),(214,154),(208,145),(205,141),(197,138),(188,134)]}
for name in polygons:
 image=Image.open(out/(name+'.png')).convert('RGBA')
 # Discard the original court pixels inside racket string holes.
 if name=='rival':
  for y in range(117,135):
   for x in range(194,212):
    q=(x-bounds[name][0],y-bounds[name][1]);r,g,b,a=image.getpixel(q)
    if r>155 and g<145 and b<150 and r>g*1.25:image.putpixel(q,(0,0,0,0))
 arm_mask=Image.new('L',im.size);ImageDraw.Draw(arm_mask).polygon(arms[name],fill=255)
 arm_mask=arm_mask.crop(bounds[name])
 body=image.copy();arm=image.copy()
 for y in range(image.height):
  for x in range(image.width):
   r,g,b,a=image.getpixel((x,y))
   if not a:
    image.putpixel((x,y),(0,0,0,0));body.putpixel((x,y),(0,0,0,0));arm.putpixel((x,y),(0,0,0,0))
   elif arm_mask.getpixel((x,y)):
    body.putpixel((x,y),(0,0,0,0))
   else:arm.putpixel((x,y),(0,0,0,0))
 image.save(out/(name+'.png'));body.save(out/(name+'-body.png'));arm.save(out/(name+'-arm.png'))
