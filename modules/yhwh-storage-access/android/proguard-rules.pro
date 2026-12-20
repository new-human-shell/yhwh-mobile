# WorkManager starts before React Native. Room and WorkManager instantiate
# these classes by reflection, so R8 must retain their no-arg constructors.
# Matches the expo-background-task fix in expo/expo@174cf926.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class * extends androidx.work.InputMerger { <init>(); }
