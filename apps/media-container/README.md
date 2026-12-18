# @akasha/media-container

The container image that prepares one original per instance on the server side: it receives the original in parts, turns it into the same renditions the command line makes locally (speech chunks, keyframes, page images, downscaled or converted images), and serves them back. Nothing in it outlives the instance.
