const fs = require('fs');
const path = 'node_modules/react-native-track-player/lib/module/NativeTrackPlayer.web.js';

if (fs.existsSync(path)) {
    let content = fs.readFileSync(path, 'utf8');
    let modified = false;

    // Check for deeply nested broken path (current error): ../../../web -> ../../web
    if (content.includes("require('../../../web')")) {
        console.log('Fixing corrupted NativeTrackPlayer.web.js (found ../../../web)...');
        content = content.replace("require('../../../web')", "require('../../web')");
        modified = true;
    }

    // Check for original incomplete path: ../web -> ../../web
    // Use a regex to match EXACTLY require('../web') to avoid matching require('../../web')
    const originalBugRegex = /require\(['"]\.\.\/web['"]\)/;
    if (originalBugRegex.test(content)) {
        console.log('Patching NativeTrackPlayer.web.js (fixing ../web)...');
        content = content.replace(originalBugRegex, "require('../../web')");
        modified = true;
    }

    if (modified) {
        fs.writeFileSync(path, content);
        console.log('File updated successfully.');
    } else {
        console.log('File is already correct.');
    }
} else {
    console.error('File not found: ' + path);
}

// RNTP 5's Media3 service has no Stop button and always builds a Play/Pause
// notification. Keep these changes in postinstall so clean Expo prebuilds work.
const serviceDir = 'node_modules/react-native-track-player/android/src/main/java/com/doublesymmetry/trackplayer/service';
const servicePath = serviceDir + '/MusicService.kt';
const original = fs.readFileSync(servicePath, 'utf8');
let service = original.replace(/\r\n/g, '\n');

function patchService(before, after) {
    if (service.includes(after)) return;
    if (service.split(before).length !== 2) {
        throw new Error('Review the Radiolla media controls patch for this RNTP version: ' + before);
    }
    service = service.replace(before, after);
}

patchService(
    '        super.onCreate()',
    `        setMediaNotificationProvider(RadiollaNotificationProvider(this))
        super.onCreate()`
);
// Media3 normally prepares the retained item before dispatching Play. RNTP's
// RemotePlay handler already loads the station, so only let that path connect.
patchService(
    '        mediaSession.player = player.forwardingPlayer',
    `        mediaSession.player = object : androidx.media3.common.ForwardingPlayer(player.forwardingPlayer) {
            override fun prepare() = Unit
        }`
);
patchService(
    '        val sessionCommandsBuilder =',
    `        if (Capability.STOP in notificationCapabilities) {
            customLayout = customLayout + RadiollaNotificationProvider.stopButton
        }
        val sessionCommandsBuilder =`
);
patchService(
    '                when (command.customAction) {',
    `                when (command.customAction) {
                    RadiollaNotificationProvider.STOP -> {
                        it.stop()
                        return Futures.immediateFuture(SessionResult(SessionResult.RESULT_SUCCESS))
                    }`
);
// With a retained queue, respect Media3's foreground timeout after Stop.
patchService(
    'super.onUpdateNotification(session, true)',
    'super.onUpdateNotification(session, startInForegroundRequired)'
);

fs.copyFileSync('plugins/RadiollaNotificationProvider.kt', serviceDir + '/RadiollaNotificationProvider.kt');
if (service !== original) fs.writeFileSync(servicePath, service);
