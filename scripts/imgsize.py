from PIL import Image
import glob,os,sys
sys.stdout.reconfigure(encoding='utf-8')
for p in sorted(glob.glob(r"C:\Users\杨\Desktop\软工实践\ban\outputs\frs-report\fig_*.png")):
    im=Image.open(p)
    print(os.path.basename(p), im.size, os.path.getsize(p))
