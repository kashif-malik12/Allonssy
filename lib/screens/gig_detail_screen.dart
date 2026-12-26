import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../core/localization/app_localizations.dart';
import '../core/service_categories.dart';
import '../models/post_model.dart';
import '../services/mention_service.dart';
import '../services/post_service.dart';
import '../services/reaction_service.dart';
import '../services/saved_post_service.dart';
import '../widgets/global_app_bar.dart';
import '../widgets/global_bottom_nav.dart';
import '../widgets/post_media_view.dart';
import '../widgets/share_button.dart';
import '../widgets/tagged_content.dart';

class GigDetailScreen extends StatefulWidget {
  final String postId;
  final int initialTab;

  const GigDetailScreen({
    super.key,
    required this.postId,
    this.initialTab = 0,
  });

  @override
  State<GigDetailScreen> createState() => _GigDetailScreenState();
}

class _GigDetailScreenState extends State<GigDetailScreen> {
  final _reactionService = ReactionService(Supabase.instance.client);
  late final _savedPostService = SavedPostService(Supabase.instance.client);
  final _questionCtrl = TextEditingController();

  bool _loading = true;
  bool _isSaved = false;
  String? _error;
  Post? _post;
  List<Map<String, dynamic>> _qaComments = [];
  List<Map<String, dynamic>> _reviews = [];
  bool _qaLoading = false;
  bool _qaSending = false;
  String? _replyToCommentId;
  String? _replyToName;
  String? _replyToUserId;
  int _selectedTab = 0;

  @override
  void initState() {
    super.initState();
    _selectedTab = widget.initialTab;
    _load();
  }

  @override
  void dispose() {
    _questionCtrl.dispose();
    super.dispose();
  }

  String _typeLabel(String? postType) {
    if (postType == 'service_offer') return 'Offering service';
    if (postType == 'service_request') return 'Requesting service';
    return '';
  }

  double? _priceFromContent(String raw) {
    final patterns = [
      RegExp(r'(?:price|budget|rate)\s*:\s*(\d+(?:[.,]\d{1,2})?)', caseSensitive: false),
      RegExp(
        r'(?:price|budget|rate)\s*:\s*(?:eur|euro|â‚¬|\$)\s*(\d+(?:[.,]\d{1,2})?)',
        caseSensitive: false,
      ),
      RegExp(r'(?:eur|euro|â‚¬)\s*(\d+(?:[.,]\d{1,2})?)', caseSensitive: false),
      RegExp(r'(\d+(?:[.,]\d{1,2})?)\s*eur', caseSensitive: false),
    ];

    for (final pattern in patterns) {
      final match = pattern.firstMatch(raw);
      if (match != null) {
        final value = (match.group(match.groupCount) ?? '').replaceAll(',', '.');
        final parsed = double.tryParse(value);
        if (parsed != null) return parsed;
      }
    }

    return null;
  }

  String _plainListingText(String raw) {
    return MentionService.parseTaggedContent(raw).body;
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final row = await Supabase.instance.client
          .from('posts')
          .select(PostService.postSelect)
          .eq('id', widget.postId)
          .inFilter('post_type', ['service_offer', 'service_request'])
          .maybeSingle();

      if (row == null) {
        throw Exception('Service not found');
      }

      final isSaved = await _savedPostService.isSaved(widget.postId);

      if (!mounted) return;
      setState(() {
        _post = Post.fromMap(row);
        _isSaved = isSaved;
      });
      await _loadQa();
      await _loadReviews();
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _toggleSave() async {
    final p = _post;
    if (p == null) return;
    final l10n = context.l10n;
    final wasSaved = _isSaved;
    setState(() => _isSaved = !wasSaved);

    try {
      if (wasSaved) {
        await _savedPostService.unsavePost(p.id);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(l10n.tr('gig_unsaved')),
            action: SnackBarAction(
              label: l10n.tr('undo'),
              onPressed: _toggleSave,
            ),
          ),
        );
      } else {
        await _savedPostService.savePost(p.id);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(l10n.tr('gig_saved'))),
        );
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _isSaved = wasSaved);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Error: $e')),
      );
    }
  }

  Future<void> _loadQa() async {
    final post = _post;
    if (post == null) return;

    setState(() => _qaLoading = true);
    try {
      final rows = await _reactionService.fetchComments(post.id);
      if (!mounted) return;
      setState(() => _qaComments = rows);
    } catch (_) {
      if (!mounted) return;
      setState(() => _qaComments = []);
    } finally {
      if (mounted) setState(() => _qaLoading = false);
    }
  }

  Future<void> _sendQuestionOrReply() async {
    final post = _post;
    final text = _questionCtrl.text.trim();
    if (post == null || text.isEmpty || _qaSending) return;

    setState(() => _qaSending = true);
    try {
      await _reactionService.addComment(
        post.id,
        text,
        parentCommentId: _replyToCommentId,
        postOwnerId: post.userId,
        parentCommentUserId: _replyToUserId,
      );
      _questionCtrl.clear();
      if (!mounted) return;
      setState(() {
        _replyToCommentId = null;
        _replyToName = null;
        _replyToUserId = null;
      });
      await _loadQa();
      await _loadReviews();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Q&A error: $e')),
      );
    } finally {
      if (mounted) setState(() => _qaSending = false);
    }
  }

  List<Map<String, dynamic>> _questionRoots() {
    return _qaComments.where((row) => row['parent_comment_id'] == null).toList();
  }

  List<Map<String, dynamic>> _answersFor(String questionId) {
    return _qaComments
        .where((row) => row['parent_comment_id']?.toString() == questionId)
        .toList();
  }

  String _displayAuthorName(Map<String, dynamic> comment, String ownerId) {
    final userId = comment['user_id']?.toString();
    if (userId == ownerId) return 'Author';
    final profile = comment['profiles'];
    final name = profile is Map ? profile['full_name']?.toString().trim() : null;
    return (name == null || name.isEmpty) ? 'User' : name;
  }

  Widget _buildQaCard({
    required Map<String, dynamic> comment,
    required String ownerId,
    required bool isAnswer,
  }) {
    final displayName = _displayAuthorName(comment, ownerId);
    final content = comment['content']?.toString() ?? '';
    final commentId = comment['id']?.toString() ?? '';
    final myId = Supabase.instance.client.auth.currentUser?.id;
    final isOwner = myId == ownerId;

    return Container(
      margin: EdgeInsets.only(top: isAnswer ? 8 : 0),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isAnswer ? const Color(0xFFF4EBDD) : Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: isAnswer ? const Color(0xFFDCC8AA) : const Color(0xFFE6DDCE),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  displayName,
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    color: isAnswer ? const Color(0xFF7A5C2E) : const Color(0xFF12211D),
                  ),
                ),
              ),
              if (!isAnswer && isOwner)
                TextButton(
                  onPressed: () {
                    setState(() {
                      _selectedTab = 1;
                      _replyToCommentId = commentId;
                      _replyToName = _displayAuthorName(comment, ownerId);
                      _replyToUserId = comment['user_id']?.toString();
                    });
                  },
                  child: const Text('Reply'),
                ),
            ],
          ),
          const SizedBox(height: 6),
          TaggedContent(content: content),
        ],
      ),
    );
  }

  Widget _buildDescriptionTab(Post p, bool canSendOffer) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
      children: [
        const Text(
          'Description',
          style: TextStyle(fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 8),
        Text(_plainListingText(p.content)),
        if (canSendOffer) ...[
          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              onPressed: () => context.push('/offer-chat/post/${p.id}/user/${p.userId}'),
              icon: const Icon(Icons.local_offer_outlined),
              label: const Text('Send Offer'),
            ),
          ),
        ],
        const SizedBox(height: 24),
        _buildReviewsSection(p),
      ],
    );
  }

  Future<void> _loadReviews() async {
    try {
      final rows = await Supabase.instance.client
          .from('gig_reviews')
          .select('id, rating, comment, created_at')
          .eq('post_id', widget.postId)
          .order('created_at', ascending: false)
          .limit(20);
      if (!mounted) return;
      setState(() {
        _reviews = List<Map<String, dynamic>>.from(
          (rows as List).map((e) => Map<String, dynamic>.from(e as Map)),
        );
      });
    } catch (_) {}
  }

  Future<void> _openReviewSheet(Post p) async {
    final uid = Supabase.instance.client.auth.currentUser?.id;
    if (uid == null) {
      context.push('/login');
      return;
    }
    int rating = 5;
    final ctrl = TextEditingController();
    bool saving = false;
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('Avis / Review', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: List.generate(5, (i) {
                  final star = i + 1;
                  return IconButton(
                    icon: Icon(
                      star <= rating ? Icons.star_rounded : Icons.star_outline_rounded,
                      color: Colors.amber.shade700,
                      size: 32,
                    ),
                    onPressed: () => setSheet(() => rating = star),
                  );
                }),
              ),
              TextField(
                controller: ctrl,
                maxLines: 3,
                maxLength: 800,
                decoration: const InputDecoration(labelText: 'Commentaire / Comment'),
              ),
              const SizedBox(height: 10),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        setSheet(() => saving = true);
                        try {
                          await Supabase.instance.client.rpc('submit_gig_review', params: {
                            'p_post_id': p.id,
                            'p_rating': rating,
                            'p_comment': ctrl.text.trim(),
                          });
                          if (ctx.mounted) Navigator.pop(ctx, true);
                        } catch (e) {
                          setSheet(() => saving = false);
                          if (ctx.mounted) {
                            ScaffoldMessenger.of(ctx).showSnackBar(SnackBar(content: Text(e.toString())));
                          }
                        }
                      },
                child: Text(saving ? '...' : 'Envoyer / Submit'),
              ),
            ],
          ),
        ),
      ),
    );
    ctrl.dispose();
    if (saved == true) _loadReviews();
  }

  Widget _buildReviewsSection(Post p) {
    final myId = Supabase.instance.client.auth.currentUser?.id;
    final canReview = myId != null && myId != p.userId;
    final avg = _reviews.isEmpty
        ? 0.0
        : _reviews.fold<double>(0, (s, r) => s + ((r['rating'] as num?)?.toDouble() ?? 0)) / _reviews.length;

    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.star_rounded, color: Colors.amber, size: 20),
                const SizedBox(width: 6),
                Text(
                  _reviews.isEmpty
                      ? 'Avis (0)'
                      : '${avg.toStringAsFixed(1)} / 5 (${_reviews.length})',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const Spacer(),
                if (canReview)
                  TextButton.icon(
                    onPressed: () => _openReviewSheet(p),
                    icon: const Icon(Icons.rate_review_outlined, size: 16),
                    label: const Text('Noter'),
                  ),
              ],
            ),
            if (_reviews.isNotEmpty) ...[
              const Divider(height: 16),
              ..._reviews.take(5).map((r) {
                final stars = (r['rating'] as num?)?.toInt() ?? 0;
                final comment = (r['comment'] ?? '').toString().trim();
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('★' * stars + '☆' * (5 - stars), style: TextStyle(color: Colors.amber.shade800, fontSize: 13)),
                      if (comment.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(comment, style: const TextStyle(fontSize: 13)),
                      ],
                    ],
                  ),
                );
              }),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildQaTab(Post p) {
    final myId = Supabase.instance.client.auth.currentUser?.id;
    final isOwner = myId == p.userId;
    final questions = _questionRoots();

    return Column(
      children: [
        Expanded(
          child: _qaLoading
              ? const Center(child: CircularProgressIndicator())
              : questions.isEmpty
                  ? const Center(child: Text('No questions yet'))
                  : ListView.separated(
                      padding: const EdgeInsets.all(16),
                      itemCount: questions.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 12),
                      itemBuilder: (_, index) {
                        final question = questions[index];
                        final questionId = question['id']?.toString() ?? '';
                        final answers = _answersFor(questionId);
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            _buildQaCard(
                              comment: question,
                              ownerId: p.userId,
                              isAnswer: false,
                            ),
                            ...answers.map(
                              (answer) => Padding(
                                padding: const EdgeInsets.only(left: 18),
                                child: _buildQaCard(
                                  comment: answer,
                                  ownerId: p.userId,
                                  isAnswer: true,
                                ),
                              ),
                            ),
                          ],
                        );
                      },
                    ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: const Color(0xFFE6DDCE)),
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (_replyToCommentId != null)
                    Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF4EBDD),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              'Replying as Author to ${_replyToName ?? 'question'}',
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                          ),
                          IconButton(
                            onPressed: () {
                              setState(() {
                                _replyToCommentId = null;
                                _replyToName = null;
                                _replyToUserId = null;
                              });
                            },
                            icon: const Icon(Icons.close),
                          ),
                        ],
                      ),
                    ),
                  TextField(
                    controller: _questionCtrl,
                    minLines: 1,
                    maxLines: 4,
                    decoration: InputDecoration(
                      hintText: isOwner
                          ? (_replyToCommentId == null
                              ? 'Reply to a question from above'
                              : 'Write your answer...')
                          : 'Ask a question about this service...',
                    ),
                  ),
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: (isOwner && _replyToCommentId == null) || _qaSending ? null : _sendQuestionOrReply,
                      child: _qaSending
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : Text(
                              isOwner
                                  ? (_replyToCommentId == null ? 'Select a question to answer' : 'Post answer')
                                  : 'Post question',
                            ),
                    ),
                  ),

                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final isFrench = context.l10n.isFrench;
    final p = _post;
    final myId = Supabase.instance.client.auth.currentUser?.id;
    final canSendOffer = p != null && myId != null && p.userId != myId;
    final effectivePrice = p == null ? null : (p.marketPrice ?? _priceFromContent(p.content));
    final priceMax = p?.marketPriceMax;
    final String priceDisplayText = effectivePrice == null
        ? (p?.postType == 'service_request' ? 'Budget open' : 'Rate on request')
        : (priceMax != null && priceMax > effectivePrice
            ? 'EUR ${effectivePrice.toStringAsFixed(2)} – EUR ${priceMax.toStringAsFixed(2)}'
            : 'EUR ${effectivePrice.toStringAsFixed(2)}');

    return Scaffold(
      appBar: GlobalAppBar(
        title: 'Service details',
        showBackIfPossible: true,
        homeRoute: '/feed',
        actions: p == null
            ? null
            : [
                IconButton(
                  icon: Icon(
                    _isSaved ? Icons.bookmark : Icons.bookmark_outline,
                    color: _isSaved ? const Color(0xFF2563EB) : null,
                  ),
                  tooltip: _isSaved
                      ? context.l10n.tr('remove_saved_gig')
                      : context.l10n.tr('save_gig'),
                  onPressed: _toggleSave,
                ),
                ShareButton(
                  url: gigShareUrl(p.id),
                  title: (p.marketTitle ?? '').trim().isNotEmpty
                      ? p.marketTitle!.trim()
                      : 'Check out this service on Allonssy',
                ),
              ],
      ),
      bottomNavigationBar: const GlobalBottomNav(),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text('Error: $_error'))
              : p == null
                  ? const Center(child: Text('Service not found'))
                  : Column(
                      children: [
                        Expanded(
                          child: ListView(
                            padding: const EdgeInsets.all(16),
                            children: [
                              if ((p.imageUrl ?? '').isNotEmpty ||
                                  (p.secondImageUrl ?? '').isNotEmpty ||
                                  (p.videoUrl ?? '').isNotEmpty)
                                PostMediaView(
                                  imageUrl: p.imageUrl,
                                  secondImageUrl: p.secondImageUrl,
                                  videoUrl: p.videoUrl,
                                )
                              else
                                SizedBox(
                                  height: 280,
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(12),
                                    child: Container(
                                      color: Colors.grey.shade200,
                                      padding: const EdgeInsets.all(8),
                                      child: const Icon(
                                        Icons.miscellaneous_services_outlined,
                                        size: 64,
                                        color: Colors.black45,
                                      ),
                                    ),
                                  ),
                                ),
                              const SizedBox(height: 16),
                              Text(
                                (p.marketTitle ?? '').trim().isNotEmpty
                                    ? p.marketTitle!.trim()
                                    : _plainListingText(p.content),
                                style: const TextStyle(
                                  fontSize: 20,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                priceDisplayText,
                                style: const TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              const SizedBox(height: 8),
                              if (((p.authorCity ?? '').trim().isNotEmpty) ||
                                  ((p.authorZipcode ?? '').trim().isNotEmpty))
                                Text(
                                  'Location: ${((p.authorCity ?? '').trim().isNotEmpty ? p.authorCity!.trim() : p.authorZipcode!.trim())}',
                                ),
                              if (((p.authorCity ?? '').trim().isNotEmpty) ||
                                  ((p.authorZipcode ?? '').trim().isNotEmpty))
                                const SizedBox(height: 8),
                              if ((p.marketCategory ?? '').isNotEmpty)
                                Text('${isFrench ? 'Catégorie' : 'Category'}: ${serviceCategoryLabel(p.marketCategory!, isFrench: isFrench)}'),
                              if ((p.postType ?? '').isNotEmpty)
                                Text('Type: ${_typeLabel(p.postType)}'),
                              const SizedBox(height: 16),
                              SegmentedButton<int>(
                                segments: const [
                                  ButtonSegment<int>(
                                    value: 0,
                                    label: Text('Description'),
                                    icon: Icon(Icons.info_outline),
                                  ),
                                  ButtonSegment<int>(
                                    value: 1,
                                    label: Text('Q&A'),
                                    icon: Icon(Icons.forum_outlined),
                                  ),
                                ],
                                selected: {_selectedTab},
                                onSelectionChanged: (value) {
                                  setState(() => _selectedTab = value.first);
                                },
                              ),
                              const SizedBox(height: 12),
                              SizedBox(
                                height: 420,
                                child: _selectedTab == 0
                                    ? _buildDescriptionTab(p, canSendOffer)
                                    : _buildQaTab(p),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
    );
  }
}
