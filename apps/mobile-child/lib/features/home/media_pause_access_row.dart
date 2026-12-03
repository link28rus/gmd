import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/native/app_control_channel.dart';
import 'home_status_row.dart';

/// Показывает настройку для фоновой паузы, когда Android требует доступ.
class MediaPauseAccessRow extends StatefulWidget {
  const MediaPauseAccessRow({super.key});

  @override
  State<MediaPauseAccessRow> createState() => _MediaPauseAccessRowState();
}

class _MediaPauseAccessRowState extends State<MediaPauseAccessRow>
    with WidgetsBindingObserver {
  bool _required = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _refresh();
  }

  Future<void> _refresh() async {
    try {
      final status = await AppControlChannel.getMediaPauseAccessStatus();
      if (mounted) setState(() => _required = status == 'required');
    } on PlatformException {
      if (mounted) setState(() => _required = false);
    } on MissingPluginException {
      if (mounted) setState(() => _required = false);
    }
  }

  Future<void> _showExplanation() async {
    final accepted = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: HomeColors.surface,
        titleTextStyle: Theme.of(
          context,
        ).textTheme.titleLarge?.copyWith(color: Colors.white),
        contentTextStyle: Theme.of(
          context,
        ).textTheme.bodyMedium?.copyWith(color: HomeColors.muted),
        title: const Text('Доступ к уведомлениям'),
        content: const Text(
          'Android открывает управление плеером, чтобы остановить YouTube '
          'при блокировке. Приложение не читает сообщения. Без этого доступа '
          'обычная блокировка продолжит работать.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Не сейчас'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Открыть настройки'),
          ),
        ],
      ),
    );
    if (accepted != true || !mounted) return;

    var opened = false;
    try {
      opened = await AppControlChannel.openMediaPauseAccessSettings();
    } on PlatformException {
      opened = false;
    } on MissingPluginException {
      opened = false;
    }
    if (!opened && mounted) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(content: Text('Не удалось открыть настройки доступа')),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!_required) return const SizedBox.shrink();
    return HomeStatusRow(
      icon: Icons.notifications_active_outlined,
      title: 'Доступ к уведомлениям',
      subtitle: 'Нужен для остановки YouTube при блокировке',
      color: HomeColors.warning,
      onTap: _showExplanation,
    );
  }
}
