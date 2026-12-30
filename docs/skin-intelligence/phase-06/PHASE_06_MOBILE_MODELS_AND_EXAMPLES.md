# Mobile models and examples: Skin Intelligence

For the developer of the ORE Care mobile app. State of 30 December 2026. The meaning of every field is in the [API contracts](PHASE_06_MOBILE_API_CONTRACTS.md).

Plain Dart 3 without any package. Copy the files, or take only the names and types into the style of your project: they do not depend on Bloc, Riverpod, Provider, Dio or code generation.

**Checked:**

- The code passes `dart analyze` in strict mode.
- It read all recorded answers of the test server, and 7,280 changed copies in which one value was null, missing or an unknown code. Only a missing `id`, `key` or `value` is refused, because the app can do nothing without it.
- The requests ran against a live local test server, from the questionnaire to deleting everything. Twelve simultaneous requests with an expired token renewed the session exactly once.
- **It has not run inside your app or on a device.**

| File | Content |
|---|---|
| [`json.dart`](#1-reading-json-safely) | Reading without crashes, texts in two languages |
| [`errors.dart`](#2-errors) | One exception for every failure |
| [`profile.dart`](#3-features-questionnaire-profile-and-privacy) | Features, older profile and analysis, questionnaire, answers, privacy, owned products |
| [`routine.dart`](#4-routine) | Routine, steps, alternatives, cart result |
| [`recommendations.dart`](#5-suggestions-and-activity) | Sections and events |
| [`api.dart`](#6-requests) | One method per request, behind an interface for your HTTP client |
| [`transport_example.dart`](#7-example-session-renewal) | Example: one renewal at a time, no header for guests |
| [`usage_example.dart`](#8-example-reporting-activity-and-the-routine-screen) | Example: activity queue, states of the routine screen, one key per tap |
| [`reminder_example.dart`](#9-example-opening-a-reminder) | Example: where a push message leads |

**Rules behind the code**

- Every code has an `unknown` value or a safe default. An unknown state of a routine counts as "must be checked", an unknown permission as "no", an unknown availability as "not sold".
- `product` in the sections and `cart` stay raw JSON, because your app already has models for the product list and the cart.
- Fields that are always empty (`confidenceScore`, `metrics`) have no property, so that nobody shows them by mistake.

## 1. Reading JSON safely

```dart
// json.dart
typedef Json = Map<String, Object?>;

/// Reads a value without ever throwing on null, a missing key or an unknown code.
extension JsonReader on Json {
  String? text(String key) => this[key] is String ? this[key] as String : null;
  bool flag(String key) => this[key] == true;
  int? whole(String key) => (this[key] as num?)?.toInt();
  double? amount(String key) => (this[key] as num?)?.toDouble();
  DateTime? time(String key) => DateTime.tryParse(text(key) ?? '');
  Json? object(String key) => (this[key] as Map?)?.cast<String, Object?>();
  List<T> list<T>(String key, T Function(Json) read) =>
      [for (final item in (this[key] as List?) ?? const []) read((item as Map).cast<String, Object?>())];
  List<String>? texts(String key) => (this[key] as List?)?.whereType<String>().toList();

  /// An id or code the app cannot do without.
  String required(String key) => text(key) ?? (throw FormatException('$key is missing'));
}

/// Values the server may extend later always end with `unknown`.
T codeOf<T>(Map<String, T> codes, String? code, T unknown) => codes[code] ?? unknown;

/// A pair of texts such as `titleEn` / `titleAr`.
class LocalText {
  const LocalText(this.en, this.ar);
  LocalText.read(Json json, String name) : this(json.text('${name}En'), json.text('${name}Ar'));
  final String? en;
  final String? ar;
  bool get isEmpty => (en ?? '').isEmpty && (ar ?? '').isEmpty;

  /// The other language is better than nothing, for example for a goal without an Arabic name.
  String of(String languageCode) => (languageCode == 'ar' ? ar ?? en : en ?? ar) ?? '';
}

/// A reason, notice, warning or problem. Show the text; use the code only for behaviour you know.
class Explained {
  Explained.fromJson(Json json) : code = json.text('code') ?? '', text = LocalText.read(json, 'text');
  final String code;
  final LocalText text;
}
```

## 2. Errors

```dart
// errors.dart
import 'json.dart';

class FieldError {
  FieldError.fromJson(Json json) : path = json.text('path') ?? '', message = json.text('message') ?? '';
  final String path;
  final String message;
}

class ApiException implements Exception {
  ApiException(this.status, {this.code, this.message, this.reason, this.limit, this.retryAfterSeconds, this.fields = const []});

  factory ApiException.fromResponse(int status, Json? body) {
    final error = body?.object('error');
    // `details` is a list for 422 and an object, or missing, for everything else.
    final Object? raw = error?['details'];
    final details = raw is Map ? raw.cast<String, Object?>() : const <String, Object?>{};
    return ApiException(
      status,
      code: body?.text('code'),
      message: body?.text('message'),
      reason: details.text('reason'),
      limit: details.whole('limit'),
      retryAfterSeconds: details.whole('retryAfterSeconds'),
      fields: body?.list('errors', FieldError.fromJson) ?? const [],
    );
  }

  final int status;
  final String? code;
  final String? message;
  final String? reason;
  final int? limit;
  final int? retryAfterSeconds;
  final List<FieldError> fields;

  bool get isFeatureOff => status == 403 && reason == 'FEATURE_NOT_AVAILABLE';
  bool get mustReload => status == 409 && const {'STALE_VERSION', 'ROUTINE_NOT_ACTIVE', 'ROUTINE_OUTDATED', 'ROUTINE_NEEDS_REVIEW', 'ALTERNATIVE_NOT_AVAILABLE'}.contains(reason);
  bool get mustReadNoticeAgain => status == 409 && reason == 'NOTICE_CHANGED';

  @override
  String toString() => 'ApiException($status, $code, $reason)';
}
```

## 3. Features, questionnaire, profile and privacy

`SkinProfile` and `SkinAnalysis` replace the classes of today's app. **They are all that the compatibility release needs.**

```dart
// profile.dart
import 'json.dart';

class Features {
  const Features({required this.skinRoutine, required this.personalizedRecommendations});
  Features.fromJson(Json json) : skinRoutine = json.flag('skinRoutine'), personalizedRecommendations = json.flag('personalizedRecommendations');

  /// Used when the request fails: never show a feature that may not be there.
  static const none = Features(skinRoutine: false, personalizedRecommendations: false);
  final bool skinRoutine;
  final bool personalizedRecommendations;
}

// ---- the older profile and analysis: every value below that is nullable really can be null ----

class SkinOption {
  SkinOption.fromJson(Json json) : id = json.required('id'), code = json.text('code') ?? '', name = json.text('name') ?? '';
  final String id;
  final String code;
  final String name;
}

class SkinProfile {
  SkinProfile.fromJson(Json json)
      : exists = json.flag('exists'),
        skinType = _option(json.object('skinType')),
        concerns = json.list('concerns', SkinOption.fromJson),
        goals = json.list('goals', SkinOption.fromJson),
        ageRange = json.object('questionnaire')?.text('ageRange'),
        productPreference = json.object('questionnaire')?.text('productPreference');

  final bool exists;
  final SkinOption? skinType;
  final List<SkinOption> concerns;
  final List<SkinOption> goals;
  final String? ageRange;
  final String? productPreference;
}

SkinOption? _option(Json? json) => json == null ? null : SkinOption.fromJson(json);

class SkinAnalysis {
  SkinAnalysis.fromJson(Json json)
      : id = json.required('id'),
        createdAt = json.time('createdAt'),
        skinType = _option(json.object('result')?.object('skinType')),
        concerns = json.object('result')?.list('concerns', SkinOption.fromJson) ?? const [],
        summary = json.object('result')?.text('summary') ?? '',
        notices = json.object('result')?.object('assessment')?.list('notices', Explained.fromJson) ?? const [];

  final String id;
  final DateTime? createdAt;
  final SkinOption? skinType;
  final List<SkinOption> concerns;
  final String summary;
  final List<Explained> notices;
  // `confidenceScore` is always null and `metrics` always empty. They are left out on purpose: show no score.
}

// ---- questionnaire ----

enum QuestionType { single, multi, allergies, ownedProducts, number, time, timezone, unknown }

const _questionTypes = {
  'SINGLE_SELECT': QuestionType.single,
  'MULTI_SELECT': QuestionType.multi,
  'ALLERGIES': QuestionType.allergies,
  'OWNED_PRODUCTS': QuestionType.ownedProducts,
  'NUMBER': QuestionType.number,
  'TIME': QuestionType.time,
  'TIMEZONE': QuestionType.timezone,
};

class AnswerOption {
  AnswerOption.fromJson(Json json)
      : value = json.required('value'),
        code = json.text('code') ?? '',
        label = LocalText.read(json, 'label'),
        description = LocalText.read(json, 'description'),
        exclusive = json.flag('exclusive'),
        adultsOnly = json.flag('adultsOnly');

  /// Send this back. For skin types, concerns and goals it is an id, otherwise a code.
  final String value;
  final String code;
  final LocalText label;
  final LocalText description;
  final bool exclusive;
  final bool adultsOnly;
}

class Question {
  Question.fromJson(Json json)
      : key = json.required('key'),
        title = LocalText.read(json, 'title'),
        description = LocalText.read(json, 'description'),
        type = codeOf(_questionTypes, json.text('type'), QuestionType.unknown),
        isRequired = json.flag('required'),
        dependsOn = json.object('visibleWhen')?.text('question'),
        dependsOnValues = json.object('visibleWhen')?.texts('in') ?? const [],
        options = json.list('options', AnswerOption.fromJson),
        maxSelections = json.whole('maxSelections'),
        min = json.amount('min'),
        max = json.amount('max'),
        currency = json.text('currency');

  final String key;
  final LocalText title;
  final LocalText description;
  final QuestionType type;
  final bool isRequired;
  final String? dependsOn;
  final List<String> dependsOnValues;
  final List<AnswerOption> options;
  final int? maxSelections;
  final double? min;
  final double? max;
  final String? currency;

  /// The question it depends on is always answered with one code.
  bool isVisible(Map<String, Object?> answers) => dependsOn == null || dependsOnValues.contains(answers[dependsOn]);
}

class QuestionScreen {
  QuestionScreen.fromJson(Json json)
      : key = json.required('key'),
        title = LocalText.read(json, 'title'),
        description = LocalText.read(json, 'description'),
        questions = json.list('questions', Question.fromJson);
  final String key;
  final LocalText title;
  final LocalText description;
  final List<Question> questions;
}

class Questionnaire {
  Questionnaire.fromJson(Json json)
      : version = json.whole('version') ?? 0,
        noticeVersion = json.object('notice')?.text('version') ?? '',
        notice = LocalText.read(json.object('notice') ?? const {}, 'text'),
        screens = json.list('screens', QuestionScreen.fromJson);
  final int version;

  /// Send exactly this value back. Never keep one in the app.
  final String noticeVersion;
  final LocalText notice;
  final List<QuestionScreen> screens;
}

// ---- answers ----

enum Completion { notStarted, incomplete, complete }

const _completions = {'NOT_STARTED': Completion.notStarted, 'INCOMPLETE': Completion.incomplete, 'COMPLETE': Completion.complete};

class ProfileDetails {
  ProfileDetails.fromJson(Json json)
      : exists = json.flag('exists'),
        version = json.whole('version') ?? 0,
        completion = codeOf(_completions, json.object('completion')?.text('status'), Completion.notStarted),
        missing = json.object('completion')?.texts('missing') ?? const [],
        isGeneralCare = json.text('carePath') != 'STANDARD',
        ageRange = json.object('age')?.text('range'),
        answers = json.object('answers'),
        statuses = json.object('statuses') ?? const {},
        notices = json.list('notices', Explained.fromJson),
        fromEarlierForm = json.text('provenance') == 'EARLIER_FORM';

  final bool exists;

  /// Send back as `expectedProfileVersion`. 0 when there is no profile.
  final int version;
  final Completion completion;
  final List<String> missing;
  final bool isGeneralCare;
  final String? ageRange;

  /// By question key; null when there is no profile. A missing answer is null, see [statuses].
  final Json? answers;

  /// NOT_ANSWERED, UNKNOWN ("not sure"), NONE, NO_PREFERENCE or SELECTED, by question key.
  final Json statuses;
  final List<Explained> notices;
  final bool fromEarlierForm;
}

// ---- privacy ----

enum Permission { notSet, granted, declined }

/// Whether the server may record what this customer does. Everything unknown counts as "no".
enum ActivityRule { allowed, ageRestricted, notAllowed, noticeOutdated }

const _permissions = {'NOT_SET': Permission.notSet, 'GRANTED': Permission.granted, 'DECLINED': Permission.declined};
const _activityRules = {
  'ALLOWED': ActivityRule.allowed,
  'AGE_RESTRICTED': ActivityRule.ageRestricted,
  'NOT_ALLOWED': ActivityRule.notAllowed,
  'NOTICE_OUTDATED': ActivityRule.noticeOutdated,
};
ActivityRule activityRuleOf(String? code) => codeOf(_activityRules, code, ActivityRule.notAllowed);

class PrivacyChoice {
  PrivacyChoice.fromJson(Json json)
      : permission = codeOf(_permissions, json.object('personalization')?.text('status'), Permission.notSet),
        decidedAt = json.object('personalization')?.time('decidedAt'),
        activity = activityRuleOf(json.text('activity')),
        currentNoticeVersion = json.text('currentNoticeVersion') ?? '';
  final Permission permission;
  final DateTime? decidedAt;
  final ActivityRule activity;
  final String currentNoticeVersion;
}

// ---- products the customer has ----

class ProductRef {
  ProductRef.fromJson(Json json)
      : id = json.required('id'),
        slug = json.text('slug') ?? '',
        name = LocalText(json.text('nameEn') ?? json.text('name'), json.text('nameAr')),
        brand = json.text('brand'),
        imageUrl = json.text('imageUrl'),
        isAvailable = json.flag('isAvailable');
  final String id;
  final String slug;
  final LocalText name;
  final String? brand;
  final String? imageUrl;
  final bool isAvailable;
}

class OwnedProduct {
  OwnedProduct.fromJson(Json json) : inUse = json.text('usage') != 'NOT_IN_USE', product = ProductRef.fromJson(json.object('product') ?? const {});
  final bool inUse;
  final ProductRef product;
}
```

## 4. Routine

```dart
// routine.dart
import 'json.dart';

enum Availability { inStock, outOfStock, notSold }

const _availabilities = {'IN_STOCK': Availability.inStock, 'OUT_OF_STOCK': Availability.outOfStock, 'NOT_SOLD': Availability.notSold};

class RoutineProduct {
  RoutineProduct.fromJson(Json json)
      : id = json.required('id'),
        slug = json.text('slug') ?? '',
        name = LocalText(json.text('nameEn') ?? json.text('name'), json.text('nameAr')),
        brand = json.text('brand'),
        imageUrl = json.text('imageUrl'),
        price = json.amount('price') ?? 0,
        compareAtPrice = json.amount('compareAtPrice'),
        currency = json.text('currency') ?? '',
        availability = codeOf(_availabilities, json.text('availability'), Availability.notSold);
  final String id;
  final String slug;
  final LocalText name;
  final String? brand;
  final String? imageUrl;
  final double price;
  final double? compareAtPrice;
  final String currency;
  final Availability availability;
}

enum Frequency { daily, everyOtherDay, weeklyLimit, asNeeded, unknown }

const _frequencies = {'DAILY': Frequency.daily, 'EVERY_OTHER_DAY': Frequency.everyOtherDay, 'WEEKLY_LIMIT': Frequency.weeklyLimit, 'AS_NEEDED': Frequency.asNeeded};

class StepUsage {
  StepUsage.fromJson(Json json)
      : isWithdrawn = json.text('status') == 'WITHDRAWN',
        frequency = codeOf(_frequencies, json.text('frequency'), Frequency.unknown),
        maxUsesPerWeek = json.whole('maxUsesPerWeek'),
        instructions = LocalText.read(json, 'instructions'),
        notes = LocalText.read(json, 'notes'),
        warnings = LocalText.read(json, 'warnings'),
        cautions = json.list('cautions', Explained.fromJson);

  /// The instructions were taken back; they are null then. Warnings are still sent.
  final bool isWithdrawn;
  final Frequency frequency;
  final int? maxUsesPerWeek;
  final LocalText instructions;
  final LocalText notes;
  final LocalText warnings;
  final List<Explained> cautions;
}

class RoutineStep {
  RoutineStep.fromJson(Json json)
      : id = json.required('id'),
        code = json.text('code') ?? '',
        name = LocalText.read(json, 'name'),
        isRequired = json.flag('isRequired'),
        unavailable = _explained(json.object('unavailable')),
        product = _product(json.object('product')),
        isOwned = json.flag('isOwned'),
        reasons = json.list('reasons', Explained.fromJson),
        review = json.list('review', Explained.fromJson),
        usage = _usage(json.object('usage')),
        scheduledDays = (json['scheduledDays'] as List?)?.whereType<int>().toList(),
        canChooseDays = json.flag('canChooseDays');

  final String id;
  final String code;
  final LocalText name;
  final bool isRequired;

  /// Why the step is empty. Null when it has a product.
  final Explained? unavailable;
  final RoutineProduct? product;
  final bool isOwned;
  final List<Explained> reasons;

  /// What is wrong with this product now.
  final List<Explained> review;
  final StepUsage? usage;

  /// 0 is Sunday. Null: not chosen yet.
  final List<int>? scheduledDays;
  final bool canChooseDays;
}

Explained? _explained(Json? json) => json == null ? null : Explained.fromJson(json);
RoutineProduct? _product(Json? json) => json == null ? null : RoutineProduct.fromJson(json);
StepUsage? _usage(Json? json) => json == null ? null : StepUsage.fromJson(json);

enum RoutineState { current, outdated, needsReview, archived }

const _states = {'CURRENT': RoutineState.current, 'OUTDATED': RoutineState.outdated, 'NEEDS_REVIEW': RoutineState.needsReview, 'ARCHIVED': RoutineState.archived};

class RoutinePeriod {
  RoutinePeriod.fromJson(Json json)
      : isMorning = json.text('period') == 'MORNING',
        title = LocalText.read(json, 'title'),
        description = LocalText.read(json, 'description'),
        steps = json.list('steps', RoutineStep.fromJson);
  final bool isMorning;
  final LocalText title;
  final LocalText description;
  final List<RoutineStep> steps;
}

class RoutineSchedule {
  RoutineSchedule.fromJson(Json json)
      : morningTime = json.text('morningTime'),
        eveningTime = json.text('eveningTime'),
        timezone = json.text('timezone'),
        remindersEnabled = json.flag('remindersEnabled');
  final String? morningTime;
  final String? eveningTime;
  final String? timezone;
  final bool remindersEnabled;
}

class Routine {
  Routine.fromJson(Json json)
      : id = json.required('id'),
        version = json.whole('version') ?? 1,
        isActive = json.flag('isActive'),
        isPartial = json.text('status') == 'PARTIAL',
        // A state the app does not know must not be followed.
        state = codeOf(_states, json.object('state')?.text('status'), RoutineState.needsReview),
        stateReasons = json.object('state')?.list('reasons', Explained.fromJson) ?? const [],
        createdAt = json.time('createdAt'),
        notices = json.list('notices', Explained.fromJson),
        currency = json.object('cost')?.text('currency') ?? '',
        currentCost = json.object('cost')?.amount('current'),
        budget = json.object('cost')?.amount('budget'),
        limitedByBudget = json.object('cost')?.flag('limitedByBudget') ?? false,
        schedule = RoutineSchedule.fromJson(json.object('schedule') ?? const {}),
        periods = json.list('periods', RoutinePeriod.fromJson);

  final String id;

  /// Send back as `expectedVersion` with every change.
  final int version;
  final bool isActive;
  final bool isPartial;
  final RoutineState state;
  final List<Explained> stateReasons;
  final DateTime? createdAt;
  final List<Explained> notices;
  final String currency;
  final double? currentCost;
  final double? budget;
  final bool limitedByBudget;
  final RoutineSchedule schedule;
  final List<RoutinePeriod> periods;

  bool get mayFollow => state == RoutineState.current || state == RoutineState.outdated;
  bool get maySwap => isActive && state == RoutineState.current;
  bool get mayBuy => mayFollow;
}

class CurrentRoutine {
  CurrentRoutine.fromJson(Json json)
      : routine = _routine(json.object('routine')),
        canGenerate = json.object('readiness')?.flag('canGenerate') ?? false,
        reasons = json.object('readiness')?.list('reasons', Explained.fromJson) ?? const [];
  final Routine? routine;
  final bool canGenerate;
  final List<Explained> reasons;
}

Routine? _routine(Json? json) => json == null ? null : Routine.fromJson(json);

enum GenerationOutcome { complete, partial, blocked, noEligibleProducts }

const _outcomes = {'COMPLETE': GenerationOutcome.complete, 'PARTIAL': GenerationOutcome.partial, 'BLOCKED': GenerationOutcome.blocked, 'NO_ELIGIBLE_PRODUCTS': GenerationOutcome.noEligibleProducts};

/// `blocked` and `noEligibleProducts` are normal answers (200), not errors. [routine] is null then.
class GenerationResult {
  GenerationResult.fromJson(Json json)
      : outcome = codeOf(_outcomes, json.text('outcome'), GenerationOutcome.blocked),
        reasons = json.list('reasons', Explained.fromJson),
        routine = _routine(json.object('routine'));
  final GenerationOutcome outcome;
  final List<Explained> reasons;
  final Routine? routine;
}

class RoutineSummary {
  RoutineSummary.fromJson(Json json)
      : id = json.required('id'),
        isActive = json.flag('isActive'),
        createdAt = json.time('createdAt'),
        archivedAt = json.time('archivedAt'),
        stepCount = json.whole('stepCount') ?? 0,
        estimatedCost = json.amount('estimatedCost'),
        currency = json.text('currency') ?? '';
  final String id;
  final bool isActive;
  final DateTime? createdAt;
  final DateTime? archivedAt;
  final int stepCount;
  final double? estimatedCost;
  final String currency;
}

class AlternativeScope {
  AlternativeScope.fromJson(Json json) : applyTo = json.text('applyTo') ?? 'STEP', routineCost = json.amount('routineCost') ?? 0;

  /// STEP or SAME_PRODUCT (morning and evening together).
  final String applyTo;
  final double routineCost;
}

class Alternative {
  Alternative.fromJson(Json json)
      : product = RoutineProduct.fromJson(json.object('product') ?? const {}),
        isOwned = json.flag('isOwned'),
        reasons = json.list('reasons', Explained.fromJson),
        scopes = json.list('appliesTo', AlternativeScope.fromJson);
  final RoutineProduct product;
  final bool isOwned;
  final List<Explained> reasons;
  final List<AlternativeScope> scopes;
}

enum CartOutcome { added, alreadyInCart, alreadyOwned, outOfStock, unavailable }

const _cartOutcomes = {
  'ADDED': CartOutcome.added,
  'ALREADY_IN_CART': CartOutcome.alreadyInCart,
  'ALREADY_OWNED': CartOutcome.alreadyOwned,
  'OUT_OF_STOCK': CartOutcome.outOfStock,
  'UNAVAILABLE': CartOutcome.unavailable,
};

class RoutineCartResult {
  RoutineCartResult.fromJson(Json json)
      : outcomes = {for (final item in json.list('items', (item) => item)) item.required('productId'): codeOf(_cartOutcomes, item.text('outcome'), CartOutcome.unavailable)},
        cart = json.object('cart') ?? const {};
  final Map<String, CartOutcome> outcomes;

  /// The same cart as `GET /cart`: read it with the model the app already has.
  final Json cart;
}
```

## 5. Suggestions and activity

```dart
// recommendations.dart
import 'json.dart';
import 'profile.dart';

enum SectionKey { forYou, completeRoutine, routineProducts, recentlyViewed, buyAgain, popular, similar, complementary, boughtTogether, alsoLike, unknown }

const sectionCodes = {
  'FOR_YOU': SectionKey.forYou,
  'COMPLETE_ROUTINE': SectionKey.completeRoutine,
  'ROUTINE_PRODUCTS': SectionKey.routineProducts,
  'RECENTLY_VIEWED': SectionKey.recentlyViewed,
  'BUY_AGAIN': SectionKey.buyAgain,
  'POPULAR': SectionKey.popular,
  'SIMILAR': SectionKey.similar,
  'COMPLEMENTARY': SectionKey.complementary,
  'BOUGHT_TOGETHER': SectionKey.boughtTogether,
  'ALSO_LIKE': SectionKey.alsoLike,
};

class SuggestedProduct {
  SuggestedProduct.fromJson(Json json)
      : product = json.object('product') ?? const {},
        reasons = json.list('reasons', Explained.fromJson),
        isOwned = json.flag('isOwned');

  /// The same object as an item of the product list: read it with the model the app already has.
  final Json product;
  final List<Explained> reasons;
  final bool isOwned;
}

class RecommendationSection {
  RecommendationSection.fromJson(Json json)
      : key = codeOf(sectionCodes, json.text('section'), SectionKey.unknown),
        contextId = json.text('contextId') ?? '',
        title = LocalText.read(json, 'title'),
        personalized = json.flag('personalized'),
        note = json.object('note') == null ? null : Explained.fromJson(json.object('note')!),
        items = json.list('items', SuggestedProduct.fromJson);

  final SectionKey key;

  /// Opaque and signed. Send it back unchanged in IMPRESSION and CLICK.
  final String contextId;

  /// Always use this title. "Recommended for you" is sent only when it is true.
  final LocalText title;
  final bool personalized;
  final Explained? note;
  final List<SuggestedProduct> items;
}

enum Personalization { on, off, signIn, notAvailable }

const _personalizations = {'ON': Personalization.on, 'OFF': Personalization.off, 'SIGN_IN': Personalization.signIn, 'NOT_AVAILABLE': Personalization.notAvailable};

class SectionsPage {
  SectionsPage.fromJson(Json json)
      : personalization = codeOf(_personalizations, json.text('personalization'), Personalization.notAvailable),
        activity = json.text('activity') == null ? null : activityRuleOf(json.text('activity')),
        sections = json.list('sections', RecommendationSection.fromJson).where((section) => section.items.isNotEmpty).toList();

  final Personalization personalization;

  /// Null for guests and while the feature is off.
  final ActivityRule? activity;
  final List<RecommendationSection> sections;

  bool get mayReportViews => activity == ActivityRule.allowed;
  bool get maySayNotInterested => activity == ActivityRule.allowed;
}

/// What happened, as the server wants it. There is no field for a search term or anything about the customer.
sealed class StoreEvent {
  const StoreEvent();
  Json toJson();
}

class ProductViewed extends StoreEvent {
  ProductViewed(this.productId, {this.fromSearch = false, DateTime? at}) : at = at ?? DateTime.now();
  final String productId;
  final bool fromSearch;
  final DateTime at;
  @override
  Json toJson() => {'type': 'PRODUCT_VIEW', 'productId': productId, 'source': fromSearch ? 'SEARCH' : 'OTHER', 'occurredAt': at.toUtc().toIso8601String()};
}

class SectionShown extends StoreEvent {
  const SectionShown(this.contextId);
  final String contextId;
  @override
  Json toJson() => {'type': 'IMPRESSION', 'contextId': contextId};
}

class SuggestionOpened extends StoreEvent {
  const SuggestionOpened(this.contextId, this.productId);
  final String contextId;
  final String productId;
  @override
  Json toJson() => {'type': 'CLICK', 'contextId': contextId, 'productId': productId};
}
```

## 6. Requests

```dart
// api.dart
import 'errors.dart';
import 'json.dart';
import 'profile.dart';
import 'recommendations.dart';
import 'routine.dart';

/// The app's own HTTP client goes behind this. It adds the base address and the access token, renews the session after a
/// 401 as it already does for every other request, returns `data` of the answer, and throws [ApiException] otherwise.
abstract interface class ApiTransport {
  Future<Object?> send(String method, String path, {Json? query, Json? body, Map<String, String>? headers});
}

class SkinIntelligenceApi {
  const SkinIntelligenceApi(this._http);
  final ApiTransport _http;

  Future<Json> _json(String method, String path, {Json? query, Json? body, Map<String, String>? headers}) async =>
      ((await _http.send(method, path, query: query, body: body, headers: headers)) as Map).cast<String, Object?>();

  Future<Features> features() async {
    try {
      return Features.fromJson(await _json('GET', '/features'));
    } on ApiException {
      return Features.none;
    }
  }

  // ---- questionnaire, answers and privacy ----

  Future<Questionnaire> questionnaire() async => Questionnaire.fromJson(await _json('GET', '/skin-profile/questionnaire'));
  Future<ProfileDetails> details() async => ProfileDetails.fromJson(await _json('GET', '/skin-profile/details'));

  /// [answers] holds only what changed: a key that is left out keeps its stored answer, null clears an optional one.
  Future<ProfileDetails> saveAnswers({required Questionnaire questionnaire, required int expectedProfileVersion, required Json answers}) async =>
      ProfileDetails.fromJson(await _json('PUT', '/skin-profile/answers', body: {
        'questionnaireVersion': questionnaire.version,
        'expectedProfileVersion': expectedProfileVersion,
        'noticeVersion': questionnaire.noticeVersion,
        'answers': answers,
      }));

  Future<List<Ingredient>> searchIngredients(String search) async =>
      (await _json('GET', '/skin-profile/ingredients', query: {'search': search})).list('items', Ingredient.fromJson);

  Future<PrivacyChoice> privacy() async => PrivacyChoice.fromJson(await _json('GET', '/skin-profile/privacy'));

  /// [noticeVersion] is the one of the text the customer has just read.
  Future<PrivacyChoice> choosePersonalization({required bool granted, required String noticeVersion}) async =>
      PrivacyChoice.fromJson(await _json('PUT', '/skin-profile/privacy', body: {'granted': granted, 'noticeVersion': noticeVersion}));

  Future<void> deleteHistory() => _http.send('DELETE', '/recommendations/history');
  Future<void> deleteAllSkinData() => _http.send('DELETE', '/skin-profile/data');

  // ---- products the customer has ----

  Future<List<OwnedProduct>> ownedProducts() async => (await _json('GET', '/skin-profile/owned-products')).list('items', OwnedProduct.fromJson);
  Future<List<ProductRef>> ownedSuggestions() async => (await _json('GET', '/skin-profile/owned-products/suggestions')).list('items', ProductRef.fromJson);
  Future<void> setOwned(String productId, {bool inUse = true}) => _http.send('PUT', '/skin-profile/owned-products/$productId', body: {'usage': inUse ? 'IN_USE' : 'NOT_IN_USE'});
  Future<void> removeOwned(String productId) => _http.send('DELETE', '/skin-profile/owned-products/$productId');

  // ---- routine ----

  Future<CurrentRoutine> currentRoutine() async => CurrentRoutine.fromJson(await _json('GET', '/routines/current'));
  Future<Routine> routine(String id) async => Routine.fromJson(await _json('GET', '/routines/$id'));
  Future<List<RoutineSummary>> routines({int page = 1, int limit = 20}) async =>
      (await _json('GET', '/routines', query: {'page': page, 'limit': limit})).list('items', RoutineSummary.fromJson);

  /// Make one [attemptKey] (a UUID) per tap and keep it when the request is repeated after a lost connection.
  Future<GenerationResult> createRoutine({required String attemptKey, bool useOwnedProducts = true}) async =>
      GenerationResult.fromJson(await _json('POST', '/routines', body: {'useOwnedProducts': useOwnedProducts}, headers: {'Idempotency-Key': attemptKey}));

  Future<List<Alternative>> alternatives(String routineId, String stepId) async =>
      (await _json('GET', '/routines/$routineId/steps/$stepId/alternatives')).list('items', Alternative.fromJson);

  /// Returns a NEW routine with a new id. Replace the one on the screen.
  Future<Routine> replaceProduct(Routine routine, String stepId, {required String productId, String applyTo = 'STEP'}) async =>
      Routine.fromJson(await _json('PATCH', '/routines/${routine.id}/steps/$stepId', body: {'expectedVersion': routine.version, 'productId': productId, 'applyTo': applyTo}));

  Future<Routine> saveSchedule(Routine routine,
          {String? morningTime, String? eveningTime, String? timezone, required bool remindersEnabled, Map<String, List<int>> daysByStep = const {}}) async =>
      Routine.fromJson(await _json('PUT', '/routines/${routine.id}/schedule', body: {
        'expectedVersion': routine.version,
        'morningTime': morningTime,
        'eveningTime': eveningTime,
        'timezone': timezone,
        'remindersEnabled': remindersEnabled,
        'steps': [
          for (final MapEntry(:key, :value) in daysByStep.entries) {'stepId': key, 'days': value},
        ],
      }));

  Future<RoutineCartResult> addRoutineToCart(String routineId, {List<String>? stepIds, bool requiredOnly = false}) async =>
      RoutineCartResult.fromJson(await _json('POST', '/routines/$routineId/cart', body: {if (stepIds != null) 'stepIds': stepIds, 'scope': requiredOnly ? 'REQUIRED' : 'ALL'}));

  Future<Routine> useAgain(String routineId, int version) async => Routine.fromJson(await _json('POST', '/routines/$routineId/activate', body: {'expectedVersion': version}));
  Future<Routine> archive(String routineId, int version) async => Routine.fromJson(await _json('POST', '/routines/$routineId/archive', body: {'expectedVersion': version}));
  Future<void> deleteRoutine(String routineId) => _http.send('DELETE', '/routines/$routineId');

  // ---- suggestions ----

  Future<SectionsPage> homeSections({int limit = 10}) async => SectionsPage.fromJson(await _json('GET', '/recommendations/home', query: {'limit': limit}));
  Future<SectionsPage> productSections(String productId, {int limit = 10}) async => SectionsPage.fromJson(await _json('GET', '/recommendations/products/$productId', query: {'limit': limit}));
  Future<SectionsPage> section(String code, {String? productId, int limit = 10}) async =>
      SectionsPage.fromJson(await _json('GET', '/recommendations/sections/$code', query: {'limit': limit, if (productId != null) 'productId': productId}));

  /// Reporting must never disturb the customer: whatever goes wrong, the events are dropped.
  Future<void> report(List<StoreEvent> events) async {
    for (var start = 0; start < events.length; start += 50) {
      try {
        await _http.send('POST', '/recommendations/events', body: {'events': [for (final event in events.skip(start).take(50)) event.toJson()]});
      } on Exception {
        return;
      }
    }
  }

  Future<void> setNotInterested(String productId, bool notInterested) => _http.send(notInterested ? 'PUT' : 'DELETE', '/recommendations/feedback/$productId');
}

/// An ingredient the customer can be allergic to.
class Ingredient {
  Ingredient.fromJson(Json json) : id = json.required('id'), name = LocalText.read(json, 'name');
  final String id;
  final LocalText name;
}
```

## 7. Example: session renewal

If the app already renews its session, keep that code. Check only that two requests can never renew at the same time.

```dart
// transport_example.dart
import 'dart:convert';
import 'dart:io';
import 'api.dart';
import 'errors.dart';
import 'json.dart';

/// Where the app keeps its tokens, for example in the secure storage of the device.
abstract interface class SessionStore {
  Future<String?> accessToken();
  Future<String?> refreshToken();
  Future<void> save(String accessToken, String refreshToken);
  Future<void> clear();
}

/// An example with dart:io. With Dio or `http` only [_request] changes.
class HttpTransport implements ApiTransport {
  HttpTransport(this.baseUrl, this._session);
  final String baseUrl;
  final SessionStore _session;
  final HttpClient _client = HttpClient()..connectionTimeout = const Duration(seconds: 15);
  Future<bool>? _renewal;

  @override
  Future<Object?> send(String method, String path, {Json? query, Json? body, Map<String, String>? headers}) async {
    final token = await _session.accessToken();
    var (status, answer) = await _request(method, path, query: query, body: body, headers: headers, token: token);
    if (status == 401 && token != null && await _renew(token)) {
      (status, answer) = await _request(method, path, query: query, body: body, headers: headers, token: await _session.accessToken());
    }
    if (status >= 400) throw ApiException.fromResponse(status, answer);
    return answer?['data'];
  }

  /// Every request that meets an expired token waits for the same renewal: a refresh token must never be used twice.
  Future<bool> _renew(String expired) async {
    if (await _session.accessToken() != expired) return await _session.accessToken() != null;
    return _renewal ??= _refresh().whenComplete(() => _renewal = null);
  }

  Future<bool> _refresh() async {
    final token = await _session.refreshToken();
    if (token == null) return false;
    final (status, answer) = await _request('POST', '/auth/refresh', body: {'refreshToken': token});
    final data = answer?.object('data');
    if (status == 200 && data != null) {
      await _session.save(data.required('accessToken'), data.required('refreshToken'));
      return true;
    }
    if (status == 401 || status == 403) await _session.clear();
    return false;
  }

  Future<(int, Json?)> _request(String method, String path, {Json? query, Json? body, Map<String, String>? headers, String? token}) async {
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: query?.map((key, value) => MapEntry(key, '$value')));
    final request = await _client.openUrl(method, uri);
    headers?.forEach(request.headers.set);
    // No header at all for guests.
    if (token != null) request.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
    if (body != null) {
      request.headers.contentType = ContentType.json;
      request.add(utf8.encode(jsonEncode(body)));
    }
    final response = await request.close();
    final text = await utf8.decodeStream(response);
    final Object? json = text.isEmpty ? null : jsonDecode(text);
    return (response.statusCode, json is Map ? json.cast<String, Object?>() : null);
  }

  void close() => _client.close(force: true);
}
```

## 8. Example: reporting activity and the routine screen

```dart
// usage_example.dart
import 'dart:async';
import 'dart:math';
import 'api.dart';
import 'errors.dart';
import 'profile.dart';
import 'recommendations.dart';
import 'routine.dart';

/// Collects what was seen and sends it together. Call [flush] when the app goes to the background, [clear] on sign-out and
/// after the customer withdrew the permission or deleted the history.
class ActivityReporter {
  ActivityReporter(this._api, {this.delay = const Duration(seconds: 5)});
  final SkinIntelligenceApi _api;
  final Duration delay;
  final List<StoreEvent> _waiting = [];
  final Set<String> _shown = {};
  Timer? _timer;

  void sectionShown(String contextId) {
    if (_shown.add(contextId)) _add(SectionShown(contextId));
  }

  void suggestionOpened(String contextId, String productId) => _add(SuggestionOpened(contextId, productId));

  /// [rule] is `activity` of the latest answer. Anything but `allowed` reports nothing.
  void productViewed(ActivityRule? rule, String productId, {bool fromSearch = false}) {
    if (rule == ActivityRule.allowed) _add(ProductViewed(productId, fromSearch: fromSearch));
  }

  void _add(StoreEvent event) {
    _waiting.add(event);
    _timer ??= Timer(delay, flush);
  }

  Future<void> flush() async {
    _timer?.cancel();
    _timer = null;
    final events = [..._waiting];
    _waiting.clear();
    if (events.isNotEmpty) await _api.report(events);
  }

  void clear() {
    _timer?.cancel();
    _timer = null;
    _waiting.clear();
    _shown.clear();
  }
}

// ---- the routine screen, independent of any state management ----

sealed class RoutineScreen {
  const RoutineScreen();
}

class RoutineLoading extends RoutineScreen {
  const RoutineLoading();
}

class RoutineFeatureOff extends RoutineScreen {
  const RoutineFeatureOff();
}

class RoutineSignedOut extends RoutineScreen {
  const RoutineSignedOut();
}

class RoutineFailed extends RoutineScreen {
  const RoutineFailed();
}

/// `value.routine` is null when there is none; `value.reasons` then says what is missing.
class RoutineReady extends RoutineScreen {
  const RoutineReady(this.value);
  final CurrentRoutine value;
}

class RoutineRepository {
  RoutineRepository(this._api);
  final SkinIntelligenceApi _api;
  String? _attemptKey;

  Future<RoutineScreen> load() async {
    try {
      return RoutineReady(await _api.currentRoutine());
    } on ApiException catch (error) {
      if (error.isFeatureOff) return const RoutineFeatureOff();
      return error.status == 401 ? const RoutineSignedOut() : const RoutineFailed();
    } on Exception {
      return const RoutineFailed();
    }
  }

  /// The key is kept while the result is unknown, so that "Try again" cannot make a second routine.
  Future<GenerationResult> create({bool useOwnedProducts = true}) async {
    final key = _attemptKey ??= newUuid();
    try {
      final result = await _api.createRoutine(attemptKey: key, useOwnedProducts: useOwnedProducts);
      _attemptKey = null;
      return result;
    } on ApiException catch (error) {
      if (error.status < 500) _attemptKey = null;
      rethrow;
    }
  }

  /// Returns the routine to show next. On a conflict the caller shows a short message and loads again.
  Future<Routine> swap(Routine routine, RoutineStep step, Alternative choice, AlternativeScope scope) =>
      _api.replaceProduct(routine, step.id, productId: choice.product.id, applyTo: scope.applyTo);
}

/// A random UUID (version 4). Use the `uuid` package if the app already has it.
String newUuid() {
  final random = Random.secure();
  final bytes = List<int>.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((byte) => byte.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}
```

## 9. Example: opening a reminder

```dart
// reminder_example.dart
/// Where a tap on a push message leads.
sealed class PushTarget {
  const PushTarget();
}

class OpenRoutine extends PushTarget {
  const OpenRoutine({required this.morning});
  final bool morning;
}

class OpenNotifications extends PushTarget {
  const OpenNotifications();
}

/// [data] is `RemoteMessage.data`. Put this before the app's own handling of orders, or call it for `type == 'ROUTINE'` only.
PushTarget targetOf(Map<String, Object?> data, {required bool routineReleased}) {
  if (data['type'] == 'ROUTINE' && data['event'] == 'ROUTINE_REMINDER' && routineReleased) {
    return OpenRoutine(morning: data['period'] == 'MORNING');
  }
  return const OpenNotifications();
}
```

## 10. Tests worth having in the app

1. Read `GET /skin-profile` with `skinType`, `ageRange` and `productPreference` null, and an analysis with `confidenceScore` null and `metrics` empty. **This is the test for the compatibility release.**
2. Read an empty `GET /recommendations` and an answer without sections.
3. Read a routine with an empty step, a withdrawn instruction and an unknown state.
4. Read an unknown section, reason, notification type and error reason.
5. Two requests meet an expired token: one renewal.
6. "Create" is tapped, the connection breaks, "Try again": the same `Idempotency-Key`.
7. After signing out nothing personal is left in memory, on the device or in the queue of events.
