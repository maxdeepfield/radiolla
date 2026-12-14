package com.doublesymmetry.trackplayer.service

import android.content.Context
import android.os.Bundle
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import com.google.common.collect.ImmutableList

@UnstableApi
internal class RadiollaNotificationProvider(context: Context) : DefaultMediaNotificationProvider(context) {
    companion object {
        // Android 13+ reads session actions. COMMAND_STOP alone has no visible button.
        const val STOP = "radiolla.stop"
        val stopButton = CommandButton.Builder(CommandButton.ICON_STOP)
            .setDisplayName("Stop")
            .setSessionCommand(SessionCommand(STOP, Bundle.EMPTY))
            .build()
    }

    // Older Android versions read the notification actions directly. Use media
    // keys so RNTP routes them to the playlist even with only one item loaded.
    override fun getMediaButtons(
        session: MediaSession,
        playerCommands: Player.Commands,
        mediaButtonPreferences: ImmutableList<CommandButton>,
        showPauseButton: Boolean
    ): ImmutableList<CommandButton> = ImmutableList.of(
        CommandButton.Builder(CommandButton.ICON_PREVIOUS)
            .setDisplayName("Previous")
            .setPlayerCommand(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
            .build(),
        if (showPauseButton) {
            CommandButton.Builder(CommandButton.ICON_STOP)
                .setDisplayName("Stop")
                .setPlayerCommand(Player.COMMAND_STOP)
                .setSlots(CommandButton.SLOT_CENTRAL)
                .build()
        } else {
            CommandButton.Builder(CommandButton.ICON_PLAY)
                .setDisplayName("Play")
                .setPlayerCommand(Player.COMMAND_PLAY_PAUSE)
                .build()
        },
        CommandButton.Builder(CommandButton.ICON_NEXT)
            .setDisplayName("Next")
            .setPlayerCommand(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
            .build()
    )
}
