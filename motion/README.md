# 3D scenes

The sources of the animated pictures in `src/scenes`. The app only ships the finished pictures, so nothing here is installed or built with it.

- `lock`: the gold lock on the sign-in screen, made with Remotion and three.js.
- `orb`: the rings in the chat, made with HyperFrames and GSAP.

To change one: `npm install`, then `npm run lock` or `npm run orb`, then turn the frames into a picture:

```
node encode.mjs out/lock 400 20 320 24 1 60 60 ../src/scenes/lock.webp
node encode.mjs out/orb 430 25 264 20 1 36 20 ../src/scenes/orb.webp
```

Remotion is free for individuals and companies of up to three people. Larger companies need a licence from remotion.dev.
