import { formatItemPath } from "@renuix/core";
import { StyleSheet, Text, View } from "react-native";

export default function Index() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Renuix</Text>
      <Text>{formatItemPath(["Closet", "Nightstand", "Filter", "Cartridge"])}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: "600",
  },
});
