// 

// Fixes

- be able to set origin for transformation: corners + center of shape
- rotation must be around center point by default
- rotation only works on first frame, must work on keyframes and tweens
- corner radius works only on first frame, must work on keyframes and tweens
- opacity only works on first frame, must work on keyframes and tweens
- letter spacing: number entry only works on first keyframe, must work on keyframes and tweens
- shape tweening should work for line drawings
- changing fps on stage doesn't change anything
- when using "back to start" button when timeline is stopped, the timeline shouldn't start playing. only if timeline is already playing, it will goto and start from frame 1


// Features, Nice to have

- when setting keyframes with different content for text fields, adding tween should transition between labels via a typewriter-like default transition