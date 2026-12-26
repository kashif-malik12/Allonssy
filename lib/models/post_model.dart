class Post {
  final String id;
  final String userId;
  final String content;

  final String? imageUrl;
  final String? secondImageUrl;
  final String? videoUrl;
  final String shareScope;
  final String? sharedPostId;
  final Post? sharedPost;

  final String visibility;
  final String? locationName;

  final double latitude;
  final double longitude;

  final DateTime createdAt;

  final String? authorName;
  final String? authorAvatarUrl;
  final String? authorType;
  final String? authorOrgKind;
  final String? authorCity;
  final String? authorZipcode;
  final String? authorBusinessType;
  final String? authorBusinessName;
  final String? authorJobTitle;

  final String? postType;
  final String? marketCategory;
  final String? marketIntent;
  final String? marketTitle;
  final double? marketPrice;
  final double? marketPriceMax;
  final double? originalPrice;
  final double? distanceKm;
  final String itemStatus;
  final String? itemCondition;
  final bool isOfficialBot;
  final bool isUnclaimed;
  final String? authorSiret;
  final String? externalSource;

  bool get isAutomatedNews =>
      (externalSource ?? '').trim().toLowerCase() == 'live_news' ||
      (authorOrgKind ?? '').trim().toLowerCase() == 'news_agency';

  bool get isNeighbourPost =>
      !isAutomatedNews &&
      !isOfficialBot &&
      (authorType ?? '').trim().toLowerCase() == 'person';

  bool get hasDiscount =>
      originalPrice != null &&
      marketPrice != null &&
      originalPrice! > marketPrice!;

  int get discountPercentage => hasDiscount
      ? (((originalPrice! - marketPrice!) / originalPrice!) * 100).round()
      : 0;

  Post({
    required this.id,
    required this.userId,
    required this.content,
    required this.visibility,
    required this.latitude,
    required this.longitude,
    required this.createdAt,
    this.imageUrl,
    this.secondImageUrl,
    this.videoUrl,
    this.shareScope = 'none',
    this.sharedPostId,
    this.sharedPost,
    this.locationName,
    this.authorName,
    this.authorAvatarUrl,
    this.authorType,
    this.authorOrgKind,
    this.authorCity,
    this.authorZipcode,
    this.authorBusinessType,
    this.authorBusinessName,
    this.authorJobTitle,
    this.postType,
    this.marketCategory,
    this.marketIntent,
    this.marketTitle,
    this.marketPrice,
    this.marketPriceMax,
    this.originalPrice,
    this.distanceKm,
    this.itemStatus = 'available',
    this.itemCondition,
    this.isOfficialBot = false,
    this.isUnclaimed = false,
    this.authorSiret,
    this.externalSource,
  });

  factory Post.fromMap(Map<String, dynamic> map) {
    final rawProfile = map['profiles'];
    final profile = rawProfile is List
        ? (rawProfile.isNotEmpty && rawProfile.first is Map
            ? Map<String, dynamic>.from(rawProfile.first as Map)
            : null)
        : (rawProfile is Map ? Map<String, dynamic>.from(rawProfile) : null);
    final nestedSharedPost = map['shared_post'];

    final String? authorName =
        (map['author_name'] as String?) ??
        profile?['full_name'] as String?;

    final String? authorAvatarUrl =
        (map['author_avatar_url'] as String?) ??
        profile?['avatar_url'] as String?;

    final String? authorCity =
        (map['author_city'] as String?) ??
        profile?['city'] as String?;

    final String? authorOrgKind =
        (map['author_org_kind'] as String?) ??
        profile?['org_kind'] as String?;

    final String? authorZipcode =
        (map['author_zipcode'] as String?) ??
        profile?['zipcode'] as String?;

    final String? authorBusinessType = profile?['business_type'] as String?;

    final String? authorBusinessName =
        (map['author_business_name'] as String?) ??
        profile?['business_name'] as String?;

    final String? authorJobTitle = profile?['job_title'] as String?;
    final bool isOfficialBot = (map['is_official_bot'] as bool?) ??
        (profile?['is_official_bot'] as bool?) ??
        false;
    final bool isUnclaimed = (map['is_unclaimed'] as bool?) ??
        (profile?['is_unclaimed'] as bool?) ??
        false;
    final String? authorSiret = (profile?['siret'] as String?)?.trim();

    return Post(
      id: map['id'] as String,
      userId: map['user_id'] as String,
      content: (map['content'] ?? '') as String,
      imageUrl: map['image_url'] as String?,
      secondImageUrl: map['second_image_url'] as String?,
      videoUrl: map['video_url'] as String?,
      shareScope: (map['share_scope'] as String?) ?? 'none',
      sharedPostId: map['shared_post_id'] as String?,
      sharedPost: nestedSharedPost is Map
          ? Post.fromMap(Map<String, dynamic>.from(nestedSharedPost))
          : null,
      visibility: (map['visibility'] as String?) ?? 'public',
      locationName: map['location_name'] as String?,
      latitude: ((map['latitude'] as num?) ?? 0).toDouble(),
      longitude: ((map['longitude'] as num?) ?? 0).toDouble(),
      createdAt: DateTime.parse(map['created_at'] as String),
      authorName: authorName,
      authorAvatarUrl: authorAvatarUrl,
      authorType: (map['author_profile_type'] as String?) ??
          (profile?['account_type'] as String?) ??
          (profile?['profile_type'] as String?),
      authorOrgKind: (map['author_org_kind'] as String?) ??
          (profile?['org_kind'] as String?) ??
          authorOrgKind,
      authorCity: authorCity,
      authorZipcode: authorZipcode,
      authorBusinessType: authorBusinessType,
      authorBusinessName: authorBusinessName,
      authorJobTitle: authorJobTitle,
      postType: map['post_type'] as String?,
      marketCategory: map['market_category'] as String?,
      marketIntent: map['market_intent'] as String?,
      marketTitle: map['market_title'] as String?,
      marketPrice: (map['market_price'] as num?)?.toDouble(),
      marketPriceMax: (map['market_price_max'] as num?)?.toDouble(),
      originalPrice: (map['original_price'] as num?)?.toDouble(),
      distanceKm: (map['distance_km'] as num?)?.toDouble(),
      itemStatus: (map['item_status'] as String?)?.trim().isNotEmpty == true
          ? (map['item_status'] as String).trim().toLowerCase()
          : 'available',
      itemCondition: (map['item_condition'] as String?)?.trim(),
      isOfficialBot: isOfficialBot,
      isUnclaimed: isUnclaimed,
      authorSiret: authorSiret,
      externalSource: (map['external_source'] as String?)?.trim(),
    );
  }
}
