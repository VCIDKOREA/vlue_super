import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
    id("com.google.gms.google-services")
}

fun gradleProp(key: String, fallback: String): String {
    val fromGradle = project.findProperty(key)?.toString()?.trim().orEmpty()
    if (fromGradle.isNotEmpty()) return fromGradle
    val localFile = rootProject.file("local.properties")
    if (localFile.exists()) {
        val props = Properties().apply {
            localFile.inputStream().use { stream -> load(stream) }
        }
        val mapped = when (key) {
            "VLUE_API_BASE_URL" -> props.getProperty("vlue.api.base.url")
            "VLUE_WEB_BASE_URL" -> props.getProperty("vlue.web.base.url")
            "VLUE_SUPABASE_URL" -> props.getProperty("vlue.supabase.url")
            "VLUE_SUPABASE_ANON_KEY" -> props.getProperty("vlue.supabase.anon.key")
            "ADMOB_APP_ID" -> props.getProperty("admob.app.id")
            "ADMOB_REWARDED_15_ID" -> props.getProperty("admob.rewarded.15.id")
            "ADMOB_REWARDED_30_ID" -> props.getProperty("admob.rewarded.30.id")
            "ADMOB_NATIVE_ID" -> props.getProperty("admob.native.id")
            "ADMOB_BANNER_ID" -> props.getProperty("admob.banner.id")
            "KAKAO_NATIVE_APP_KEY" -> props.getProperty("kakao.native.app.key")
            "KAKAO_JAVASCRIPT_KEY" -> props.getProperty("kakao.javascript.key")
            else -> null
        }
        val value = mapped?.trim().orEmpty()
        if (value.isNotEmpty()) return value
    }
    return fallback
}

val vlueApiBase = gradleProp("VLUE_API_BASE_URL", "https://api.vlue.kr")
val vlueWebBase = gradleProp("VLUE_WEB_BASE_URL", "https://www.vlue.kr")
val vlueSupabaseUrl = gradleProp("VLUE_SUPABASE_URL", "")
val vlueSupabaseAnon = gradleProp("VLUE_SUPABASE_ANON_KEY", "")
/* Google 공식 테스트 ID. 출시 전 local.properties/Gradle secret으로 실 ID를 반드시 주입한다. */
val admobAppId = gradleProp("ADMOB_APP_ID", "ca-app-pub-3940256099942544~3347511713")
val admobRewarded15Id = gradleProp("ADMOB_REWARDED_15_ID", "ca-app-pub-3940256099942544/5224354917")
val admobRewarded30Id = gradleProp("ADMOB_REWARDED_30_ID", "ca-app-pub-3940256099942544/5224354917")
val admobNativeId = gradleProp("ADMOB_NATIVE_ID", "ca-app-pub-3940256099942544/2247696110")
val admobBannerId = gradleProp("ADMOB_BANNER_ID", "ca-app-pub-3940256099942544/6300978111")
/* 카카오 네이티브 앱 키 → scheme kakao{key}://kakaolink (local.properties: kakao.native.app.key) */
val kakaoNativeAppKey =
    gradleProp("KAKAO_NATIVE_APP_KEY", "").ifEmpty {
        val localFile = rootProject.file("local.properties")
        if (localFile.exists()) {
            val props = Properties().apply {
                localFile.inputStream().use { stream -> load(stream) }
            }
            props.getProperty("kakao.native.app.key")?.trim().orEmpty()
        } else {
            ""
        }
    }.ifEmpty { "da99c2f9e5586e84a3f4fb728a2095ee" }
/* JS 키 — 네이티브 Share 실패 시 숨은 WebView 폴백 (웹과 동일) */
val kakaoJavascriptKey =
    gradleProp("KAKAO_JAVASCRIPT_KEY", "").ifEmpty {
        val localFile = rootProject.file("local.properties")
        if (localFile.exists()) {
            val props = Properties().apply {
                localFile.inputStream().use { stream -> load(stream) }
            }
            props.getProperty("kakao.javascript.key")?.trim().orEmpty()
        } else {
            ""
        }
    }.ifEmpty { kakaoNativeAppKey }

/** 릴리즈 서명 — keystore.properties 있으면 실키, 없으면 debug 키로 서명(스토어 제출 전 교체) */
val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) {
        keystorePropsFile.inputStream().use { stream -> load(stream) }
    }
}
val storeFilePath = keystoreProps.getProperty("storeFile").orEmpty().trim()
val hasReleaseKeystore =
    keystorePropsFile.exists() &&
        storeFilePath.isNotEmpty() &&
        rootProject.file(storeFilePath).exists()

android {
    namespace = "kr.vlue.calloverlay"
    compileSdk = 36

    defaultConfig {
        minSdk = 26
        targetSdk = 36
        versionCode = 116
        versionName = "1.0.60"
        buildConfigField("String", "API_BASE_URL", "\"$vlueApiBase\"")
        buildConfigField("String", "WEB_BASE_URL", "\"$vlueWebBase\"")
        buildConfigField("String", "SUPABASE_URL", "\"$vlueSupabaseUrl\"")
        buildConfigField("String", "SUPABASE_ANON_KEY", "\"$vlueSupabaseAnon\"")
        buildConfigField("String", "ADMOB_REWARDED_15_ID", "\"$admobRewarded15Id\"")
        buildConfigField("String", "ADMOB_REWARDED_30_ID", "\"$admobRewarded30Id\"")
        buildConfigField("String", "ADMOB_NATIVE_ID", "\"$admobNativeId\"")
        buildConfigField("String", "ADMOB_BANNER_ID", "\"$admobBannerId\"")
        buildConfigField("String", "KAKAO_NATIVE_APP_KEY", "\"$kakaoNativeAppKey\"")
        buildConfigField("String", "KAKAO_JAVASCRIPT_KEY", "\"$kakaoJavascriptKey\"")
        manifestPlaceholders["admobAppId"] = admobAppId
        manifestPlaceholders["kakaoScheme"] = "kakao$kakaoNativeAppKey"

        ndk {
            abiFilters += listOf("armeabi-v7a", "arm64-v8a", "x86", "x86_64")
        }
        externalNativeBuild {
            cmake {
                arguments("-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON")
                cppFlags("-Wl,-z,max-page-size=16384")
            }
            ndkBuild {
                arguments("APP_LDFLAGS+=-Wl,-z,max-page-size=16384")
            }
        }
    }

    /* AAB/APK 파일명에 버전명·버전코드를 넣어 스토어 업로드본이 섞이지 않게 한다. */
    base {
        archivesName.set(
            "vlue-${defaultConfig.versionName}-${defaultConfig.versionCode}"
        )
    }

    flavorDimensions += "audience"
    productFlavors {
        create("parent") {
            dimension = "audience"
            isDefault = true
            /* Play·Firebase에 등록된 부모 앱. 만 12세 이상, 결제·광고·전체 기능 */
            applicationId = "kr.vlue.app"
            buildConfigField("boolean", "IS_KIDS_APP", "false")
        }
        create("kids") {
            dimension = "audience"
            /* 전체이용가 라이트 패키지. 결제·명함 생성·슬롯 결제 없음 */
            applicationId = "com.vlue.kids"
            buildConfigField("boolean", "IS_KIDS_APP", "true")
        }
    }

    signingConfigs {
        create("release") {
            if (hasReleaseKeystore) {
                storeFile = rootProject.file(storeFilePath)
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        getByName("debug") {
            isDebuggable = true
            isMinifyEnabled = false
        }
        getByName("release") {
            isDebuggable = false
            /* USB NTFS zip 손상 회피: 스토어 AAB는 기기 ABI만 포함 (x86 에뮬은 debug) */
            ndk {
                abiFilters.clear()
                abiFilters += listOf("armeabi-v7a", "arm64-v8a")
            }
            /* 저메모리 PC에서 R8 OOM 방지 — 상태바 핫픽스 AAB용. 이후 RAM 여유 시 다시 true */
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = if (hasReleaseKeystore) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    packaging {
        jniLibs {
            /* 16KB 페이지 크기 대응: uncompressed 라이브러리 정렬 이슈 방지 (설치 시 16KB 정렬 추출) */
            useLegacyPackaging = true
        }
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.webkit:webkit:1.10.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-ktx:2.7.0")
    implementation("androidx.recyclerview:recyclerview:1.1.0")
    implementation("com.google.code.gson:gson:2.10")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
    implementation("com.google.android.gms:play-services-ads:23.6.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")
    implementation("androidx.work:work-runtime-ktx:2.9.1")

    implementation("com.google.mlkit:text-recognition-korean:16.0.1")
    implementation("com.google.mlkit:translate:17.0.3")

    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")
    implementation("net.zetetic:sqlcipher-android:4.6.1")
    implementation("androidx.sqlite:sqlite:2.4.0")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging-ktx")

    /* 플로팅 DCC공유 — 앱 UI 없이 카톡 공유 창 직행 */
    implementation("com.kakao.sdk:v2-share:2.20.6")
    /* 카카오 내비 — 외부 내비 핸드오프 (openKakaoNavi JS bridge) */
    implementation("com.kakao.sdk:v2-navi:2.20.6")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    testImplementation("org.robolectric:robolectric:4.12.2")
}
