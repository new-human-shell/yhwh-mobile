#import <TargetConditionals.h>
#if TARGET_OS_IOS
#import <AVFoundation/AVFoundation.h>
@import MediaToolbox;
#import <stdatomic.h>
#import <stdint.h>
#import <stdlib.h>

// Audio render callbacks must not lock, allocate, or message Objective-C objects.
// The tap owns this state until AVFoundation has stopped using it.
typedef struct {
  _Atomic(float) gain;
  atomic_int bits;
} VideoSamples;

static void startTap(MTAudioProcessingTapRef tap, void *info, void **storage) {
  *storage = info;
}

static void endTap(MTAudioProcessingTapRef tap) {
  free(MTAudioProcessingTapGetStorage(tap));
}

static void prepareTap(MTAudioProcessingTapRef tap, CMItemCount frames,
                       const AudioStreamBasicDescription *format) {
  VideoSamples *samples = MTAudioProcessingTapGetStorage(tap);
  int bits = 0;
  const AudioFormatFlags flags = format->mFormatFlags;
  if (format->mFormatID == kAudioFormatLinearPCM && !(flags & kAudioFormatFlagIsBigEndian)) {
    if ((flags & kAudioFormatFlagIsFloat) && format->mBitsPerChannel == 32) bits = 32;
    if ((flags & kAudioFormatFlagIsSignedInteger) && format->mBitsPerChannel == 16) bits = 16;
  }
  atomic_store(&samples->bits, bits);
}

static void processTap(MTAudioProcessingTapRef tap, CMItemCount frames, MTAudioProcessingTapFlags flags,
                       AudioBufferList *buffers, CMItemCount *count, MTAudioProcessingTapFlags *outFlags) {
  if (MTAudioProcessingTapGetSourceAudio(tap, frames, buffers, outFlags, NULL, count) != noErr) {
    *count = 0;
    return;
  }
  VideoSamples *samples = MTAudioProcessingTapGetStorage(tap);
  float gain = atomic_load_explicit(&samples->gain, memory_order_relaxed);
  int bits = atomic_load_explicit(&samples->bits, memory_order_relaxed);
  if (gain <= 1 || bits == 0 || *count <= 0) return;

  for (UInt32 i = 0; i < buffers->mNumberBuffers; ++i) {
    AudioBuffer buffer = buffers->mBuffers[i];
    if (!buffer.mData) continue;
    size_t n = buffer.mDataByteSize / (bits / 8);
    size_t valid = (size_t)*count * buffer.mNumberChannels;
    if (n > valid) n = valid;
    if (bits == 32) {
      float *data = buffer.mData;
      for (size_t j = 0; j < n; ++j) {
        float v = data[j] * gain;
        data[j] = v > 1 ? 1 : (v < -1 ? -1 : v);
      }
    } else {
      int16_t *data = buffer.mData;
      for (size_t j = 0; j < n; ++j) {
        float v = data[j] * gain;
        data[j] = v > INT16_MAX ? INT16_MAX : (v < INT16_MIN ? INT16_MIN : (int16_t)v);
      }
    }
  }
}

// One handle per player item. Never replace an existing mix or change AVAudioSession.
@interface YHWHVideoGain : NSObject
@property (nonatomic, weak) AVPlayerItem *item;
@property (nonatomic, strong) AVAudioMix *mix;
@property (nonatomic, assign) VideoSamples *samples;
@end

@implementation YHWHVideoGain
@end

void *YHWHVideoGainCreate(const void *rawItem) {
  AVPlayerItem *item = (__bridge AVPlayerItem *)rawItem;
  AVAsset *asset = item.asset;
  if (item.audioMix || ![asset isKindOfClass:AVURLAsset.class] ||
      !((AVURLAsset *)asset).URL.isFileURL || asset.hasProtectedContent) return NULL;
  AVAssetTrack *track = nil;
  for (AVPlayerItemTrack *candidate in item.tracks) {
    if (candidate.enabled && [candidate.assetTrack.mediaType isEqualToString:AVMediaTypeAudio]) {
      if (track) return NULL;
      track = candidate.assetTrack;
    }
  }
  if (!track) return NULL;

  VideoSamples *samples = calloc(1, sizeof(*samples));
  if (!samples) return NULL;
  atomic_init(&samples->gain, 1);
  atomic_init(&samples->bits, 0);
  MTAudioProcessingTapCallbacks callbacks = {
    kMTAudioProcessingTapCallbacksVersion_0, samples, startTap, endTap, prepareTap, NULL, processTap
  };
  MTAudioProcessingTapRef tap = NULL;
  if (MTAudioProcessingTapCreate(kCFAllocatorDefault, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap) != noErr) {
    free(samples);
    return NULL;
  }
  AVMutableAudioMixInputParameters *input = [AVMutableAudioMixInputParameters audioMixInputParametersWithTrack:track];
  input.audioTapProcessor = tap;
  CFRelease(tap);
  AVMutableAudioMix *mix = [AVMutableAudioMix audioMix];
  mix.inputParameters = @[input];
  item.audioMix = mix;
  YHWHVideoGain *handle = [YHWHVideoGain new];
  handle.item = item;
  handle.mix = item.audioMix;
  handle.samples = samples;
  if (!handle.mix) return NULL;
  return (__bridge_retained void *)handle;
}

int32_t YHWHVideoGainReady(void *raw) {
  YHWHVideoGain *handle = (__bridge YHWHVideoGain *)raw;
  return handle.item.audioMix == handle.mix && atomic_load(&handle.samples->bits) != 0;
}

void YHWHVideoGainSet(void *raw, float gain) {
  YHWHVideoGain *handle = (__bridge YHWHVideoGain *)raw;
  atomic_store(&handle.samples->gain, gain);
}

void YHWHVideoGainDestroy(void *raw) {
  YHWHVideoGain *handle = (__bridge_transfer YHWHVideoGain *)raw;
  atomic_store(&handle.samples->gain, 1);
  if (handle.item.audioMix == handle.mix) handle.item.audioMix = nil;
}
#endif
