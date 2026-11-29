plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.chaquo.python")
}

// CI passes -PvCode=<run number>. Release tags are v1.0.<vCode>; the updater compares that number.
val vCode = (project.findProperty("vCode") as String?)?.toInt() ?: 1
val ks = file("release.p12")

android {
    namespace = "com.daviied.mixdeck"
    compileSdk = 34
    defaultConfig {
        applicationId = "com.daviied.mixdeck"
        minSdk = 24
        targetSdk = 34
        versionCode = vCode
        versionName = "1.0.$vCode"
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") // Python 3.12 has no 32-bit ARM build }
    }
    signingConfigs {
        create("release") {
            storeFile = ks
            storeType = "pkcs12"
            storePassword = System.getenv("KEYSTORE_PASSWORD")
            keyAlias = "mixdeck"
            keyPassword = System.getenv("KEYSTORE_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (ks.exists()) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

chaquopy {
    defaultConfig {
        version = "3.12"
        pyc { src = false }
        extractPackages("app_x32", "app_sq") // the servers read web files from disk
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
}
