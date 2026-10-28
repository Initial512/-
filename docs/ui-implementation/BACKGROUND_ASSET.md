# 月白生产背景资源

最终文件：`health-ai-app/assets/moonlight-background.png`。内置image_gen生成，未使用CLI/API替代；它是不含UI、文字、餐食或人物的静态氛围背景，不是整屏设计截图，也不处理用户照片。PNG原文件直接复制到项目，未用Python改图。

生成提示原文：

```text
Create a production app BACKGROUND BITMAP ONLY, portrait phone proportion 9:20, soft moon-white nearly white translucent pearl silk surface, exceptionally quiet pale ice-blue and faint lavender environmental light concentrated near bottom corners and one diagonal misty reflection, subtle diffused material depth like frosted moonstone, expansive clean light center to support crisp dark Chinese text over it. Premium Editorial Wellness C月白 identity. NO food, NO plates, NO people, NO plants, NO UI, NO text, NO buttons, NO circles or card silhouettes, NO devices, NO gems, NO sharp crystals, NO fake dashboard. Background remains light and low contrast, no busy texture, no high-frequency detail; softly blended light through misted glass rather than saturated gradient blobs. Output a single clean flat image asset suitable for ImageBackground in native React Native, not a presentation mockup.
```

其余图标由统一原生SVG几何表达；食品照片仅来自原有本机照片路径。设计参考与生成提示不上传为生产界面资源。
