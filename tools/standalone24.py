from pathlib import Path
import re,base64,json,posixpath
d=Path('dist')
def uri(m,b):return 'data:'+m+';base64,'+base64.b64encode(b).decode()
def read(f):return (d/f).read_text(encoding='utf8')
html=read('index.html')
css=read('css/style.css').replace("@import url('../fonts/fonts.css');",re.sub(r"url\('([^']+)'\)",lambda m:'url('+uri('font/woff2',(d/'fonts'/m[1]).read_bytes())+')',read('fonts/fonts.css')))
html=html.replace('<link rel="stylesheet" href="./css/style.css" />','<style>'+css+'</style>').replace('img/logo.svg',uri('image/svg+xml',(d/'img/logo.svg').read_bytes()))
imports={}
def visit(f):
 if f in imports:return
 imports[f]=None
 def dep(m):
  spec=m[2]
  if spec=='three':target='vendor/three.module.js'
  elif spec.startswith('three/addons/'):target=spec[6:]
  elif spec.startswith('.'):target=posixpath.normpath(posixpath.join(posixpath.dirname(f),spec))
  elif spec.startswith('/'):target=spec[1:]
  else:return m[0]
  if not (d/target).is_file():return m[0]
  visit(target)
  return m[1]+'m24/'+target+m[3]
 code=read(f)
 if not f.startswith('vendor'):code=re.sub(r"""((?:\bfrom\s*|\bimport\s*\(?\s*)['"])([^'"\n]+)(['"])""",dep,code)
 imports[f]=uri('text/javascript',code.encode())
visit('js/main.js')
html=re.sub(r'<script type="importmap">.*?</script>','<script>window.ST_NO_ONLINE=true</script><script type="importmap">'+json.dumps({'imports':{'m24/'+f:v for f,v in imports.items()}})+'</script>',html)
html=html.replace("s.src = 'js/main.js'","s.textContent = 'import \"m24/js/main.js\";'")
Path('dist/Play24-Parkside.html').write_text(html,encoding='utf8')
print(len(imports))

