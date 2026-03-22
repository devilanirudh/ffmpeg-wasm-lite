# syntax=docker/dockerfile-upstream:master-labs
#
# ffmpeg-lite: Minimal FFmpeg WASM build for video compression
# Only includes: x264 encoder, h264 decoder, mp4 muxer/demuxer, scale filter
# Result: ~4-5 MB WASM vs ~32 MB for the full build
#

# Base emsdk image with environment variables.
FROM emscripten/emsdk:3.1.40 AS emsdk-base
ARG EXTRA_CFLAGS
ARG EXTRA_LDFLAGS
ARG FFMPEG_ST
ARG FFMPEG_MT
ENV INSTALL_DIR=/opt
ENV FFMPEG_VERSION=n5.1.4
ENV CFLAGS="-I$INSTALL_DIR/include $CFLAGS $EXTRA_CFLAGS"
ENV CXXFLAGS="$CFLAGS"
ENV LDFLAGS="-L$INSTALL_DIR/lib $LDFLAGS $CFLAGS $EXTRA_LDFLAGS"
ENV EM_PKG_CONFIG_PATH=$EM_PKG_CONFIG_PATH:$INSTALL_DIR/lib/pkgconfig:/emsdk/upstream/emscripten/system/lib/pkgconfig
ENV EM_TOOLCHAIN_FILE=$EMSDK/upstream/emscripten/cmake/Modules/Platform/Emscripten.cmake
ENV PKG_CONFIG_PATH=$PKG_CONFIG_PATH:$EM_PKG_CONFIG_PATH
ENV FFMPEG_ST=$FFMPEG_ST
ENV FFMPEG_MT=$FFMPEG_MT
RUN apt-get update && \
      apt-get install -y pkg-config autoconf automake libtool ragel

# Build x264 (only external lib we need)
FROM emsdk-base AS x264-builder
ENV X264_BRANCH=4-cores
ADD https://github.com/ffmpegwasm/x264.git#$X264_BRANCH /src
COPY build/x264.sh /src/build.sh
RUN bash -x /src/build.sh

# Build zlib (needed for mp4 container)
FROM emsdk-base AS zlib-builder
ENV ZLIB_BRANCH=v1.2.11
ADD https://github.com/ffmpegwasm/zlib.git#$ZLIB_BRANCH /src
COPY build/zlib.sh /src/build.sh
RUN bash -x /src/build.sh

# Base ffmpeg image — only x264 and zlib
FROM emsdk-base AS ffmpeg-base
RUN embuilder build sdl2 sdl2-mt
ADD https://github.com/FFmpeg/FFmpeg.git#$FFMPEG_VERSION /src
COPY --from=x264-builder $INSTALL_DIR $INSTALL_DIR
COPY --from=zlib-builder $INSTALL_DIR $INSTALL_DIR

# Build ffmpeg with --disable-everything, then selectively enable only what we need
FROM ffmpeg-base AS ffmpeg-builder
COPY build/ffmpeg.sh /src/build.sh
RUN bash -x /src/build.sh \
      --enable-gpl \
      --disable-pthreads \
      --disable-w32threads \
      --disable-os2threads \
      --disable-everything \
      --enable-libx264 \
      --enable-zlib \
      \
      --enable-encoder=libx264 \
      \
      --enable-decoder=h264 \
      --enable-decoder=hevc \
      --enable-decoder=mpeg4 \
      --enable-decoder=mpeg2video \
      --enable-decoder=mpeg1video \
      --enable-decoder=vp8 \
      --enable-decoder=vp9 \
      --enable-decoder=av1 \
      --enable-decoder=wmv1 \
      --enable-decoder=wmv2 \
      --enable-decoder=wmv3 \
      --enable-decoder=vc1 \
      --enable-decoder=mjpeg \
      --enable-decoder=prores \
      --enable-decoder=flv \
      --enable-decoder=rawvideo \
      --enable-decoder=theora \
      --enable-decoder=gif \
      --enable-decoder=msmpeg4v1 \
      --enable-decoder=msmpeg4v2 \
      --enable-decoder=msmpeg4v3 \
      \
      --enable-demuxer=mov \
      --enable-demuxer=matroska \
      --enable-demuxer=avi \
      --enable-demuxer=flv \
      --enable-demuxer=mpegts \
      --enable-demuxer=mpegps \
      --enable-demuxer=asf \
      --enable-demuxer=rawvideo \
      --enable-demuxer=concat \
      --enable-demuxer=ogg \
      --enable-demuxer=gif \
      --enable-demuxer=image2 \
      \
      --enable-muxer=mp4 \
      \
      --enable-parser=h264 \
      --enable-parser=hevc \
      --enable-parser=mpeg4video \
      --enable-parser=mpegvideo \
      --enable-parser=vp8 \
      --enable-parser=vp9 \
      --enable-parser=av1 \
      --enable-parser=vc1 \
      \
      --enable-protocol=file \
      \
      --enable-filter=null \
      --enable-filter=format \
      --enable-filter=scale \
      --enable-filter=fps

# Build ffmpeg.wasm
FROM ffmpeg-builder AS ffmpeg-wasm-builder
COPY src/bind /src/src/bind
COPY src/fftools /src/src/fftools
COPY build/ffmpeg-wasm.sh build.sh
ENV FFMPEG_LIBS \
      -lx264 \
      -lz
RUN mkdir -p /src/dist/umd && bash -x /src/build.sh \
      ${FFMPEG_LIBS} \
      -s INITIAL_MEMORY=33554432 \
      -o dist/umd/ffmpeg-core.js
RUN mkdir -p /src/dist/esm && bash -x /src/build.sh \
      ${FFMPEG_LIBS} \
      -sEXPORT_ES6 \
      -s INITIAL_MEMORY=33554432 \
      -o dist/esm/ffmpeg-core.js

# Export
FROM scratch AS exportor
COPY --from=ffmpeg-wasm-builder /src/dist /dist
