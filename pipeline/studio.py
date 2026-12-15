"""Stage 4. Generate a linear, lat-long 4K studio environment."""
from pathlib import Path
import bpy
import numpy as np

root = Path(__file__).resolve().parents[1]
dst = root/'public/assets/hdri/studio_showroom_4k.exr'
dst.parent.mkdir(exist_ok=True)
w,h = 4096,2048
az = np.linspace(-180,180,w,endpoint=False,dtype='f')[None,:]
el = np.linspace(-90,90,h,dtype='f')[:,None]
rgba = np.ones((h,w,4),dtype='f')
rgb = rgba[:,:,:3]
rgb[:] = (.18+.18*np.exp(-((el+22)/25)**2))[:,:,None]*np.array([.92,.96,1.])
def panel(yaw,pitch,width,height,power,tint=(1,.985,.945),soft=.55):
    x = abs((az-yaw+180)%360-180)-width/2
    y = abs(el-pitch)-height/2
    a = np.clip(.5-np.maximum(x,y)/soft,0,1)[:,:,None]
    rgb[:] += a*a*(3-2*a)*(np.array(tint,dtype='f')*power-rgb)
for angle in (-112,-64,11,96,152):
    panel(angle,14,18,76,.009,soft=1.2)
for angle in (-151,-26,76,133):
    panel(angle,14,6,55,3.9,(.7,.82,1))
panel(-55,39,79,14,9.5)
panel(130,48,89,11,13,(.76,.87,1))
panel(32,18,37,39,2.4)
panel(-142,21,22,46,3.8)
for angle in range(-150,181,60):
    panel(angle,72,56,16,5.6)
im = bpy.data.images.new('Strip bank • studio',w,h,float_buffer=True)
im.pixels.foreach_set(rgba.ravel())
im.filepath_raw = str(dst)
im.file_format = 'OPEN_EXR'
scene = bpy.context.scene
settings = scene.render.image_settings
settings.file_format = 'OPEN_EXR'
settings.color_mode = 'RGB'
settings.color_depth = '32'
settings.exr_codec = 'ZIP'
im.save_render(str(dst),scene=scene)
print(dst,im.size[:],rgb.min(),rgb.max())
