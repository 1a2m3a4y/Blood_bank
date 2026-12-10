FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build
COPY services/eureka-server/pom.xml ./pom.xml
COPY services/eureka-server/src ./src
RUN mvn -q -DskipTests package

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
COPY --from=build /build/target/eureka-server-1.0.0.jar ./eureka-server.jar
EXPOSE 8761
ENTRYPOINT ["java", "-jar", "/app/eureka-server.jar"]
