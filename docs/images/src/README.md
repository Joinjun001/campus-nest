# README 이미지 원본

`hero.html`, `flow.html`, `social.html`은 README 대표 이미지, 작동 방식 그림, GitHub 소셜 미리보기의 원본입니다. 그림은 직접 그린 SVG이고, 글꼴은 npm의 `@fontsource/bungee`, `@fontsource/jua`, `@fontsource/gaegu`(모두 SIL OFL)를 씁니다.

다시 만들 때:

```bash
cd docs/images/src
for f in bungee jua gaegu; do npm pack -s @fontsource/$f && tar xzf fontsource-$f-*.tgz && mv package fontsource-$f; done
google-chrome --headless=new --hide-scrollbars --virtual-time-budget=3000 --window-size=2048,512 --screenshot=../hero.png hero.html
google-chrome --headless=new --hide-scrollbars --virtual-time-budget=3000 --window-size=1600,600 --screenshot=../how-it-works.png flow.html
google-chrome --headless=new --hide-scrollbars --virtual-time-budget=3000 --window-size=1280,640 --screenshot=social.png social.html
```

`social.png`는 JPG로 바꿔 `../social-preview.jpg`로 저장한 뒤 GitHub 저장소 설정의 Social preview에 올립니다. 내려받은 글꼴 폴더와 `.tgz`는 커밋하지 않습니다.
